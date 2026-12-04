import { UnrecoverableError } from 'bullmq';
import { tx } from '../db.js';
import { publish } from '../events.js';
import { getQueue } from '../queue.js';
import * as store from '../store.js';
import { findTrigger, getChildren, validateGraph } from './graph.js';
import { getNodeType } from './nodes/index.js';
import { render, renderDeep } from './template.js';

/*
 * Execution model
 * ---------------
 * Every node in a run is its own BullMQ job ("step"). When a step succeeds it queues its children.
 * Why one job per step instead of one job per run?
 *   - retries are per step: a flaky API call is retried without re-running the steps before it
 *   - a Delay node just queues the next step with a delay: no worker sits idle waiting
 *   - steps of different runs (and parallel branches) spread across all workers
 * Postgres holds the truth (runs + steps); Redis holds the work queue.
 */

export class WorkflowInvalidError extends Error {
  constructor(errors) {
    super(`Workflow is not valid: ${errors.join('; ')}`);
    this.errors = errors;
    this.status = 422;
  }
}

function attemptsFor(node) {
  const def = getNodeType(node.type);
  if (!def?.retryable) return 1;
  const retries = Math.min(Math.max(Number(node.data?.config?.retries ?? 3) || 0, 0), 10);
  return retries + 1;
}

async function enqueueSteps(run, nodes, delayMs = 0) {
  const queue = getQueue();
  await Promise.all(
    nodes.map((node) =>
      queue.add(
        'step',
        { runId: run.id, workflowId: run.workflow_id, nodeId: node.id },
        {
          // Deterministic id: queuing the same step twice (e.g. after a crash) is a no-op.
          jobId: `${run.id}__${node.id}`,
          delay: delayMs,
          attempts: attemptsFor(node),
          backoff: { type: 'exponential', delay: 2000 },
        },
      ),
    ),
  );
}

async function finishIfDone(run) {
  const finished = await store.finishRunIfDone(run.id);
  if (finished) {
    await publish({ type: 'run.finished', workflowId: run.workflow_id, runId: run.id, status: 'success' });
  }
  return finished;
}

/** Start a run: snapshot the graph, record the trigger's data, queue the first steps. */
export async function startRun(workflow, { triggerType, triggerData }) {
  const graph = workflow.graph;
  const errors = validateGraph(graph);
  if (errors.length) throw new WorkflowInvalidError(errors);

  const trigger = findTrigger(graph);
  const children = getChildren(graph, trigger.id);

  const run = await tx(async (client) => {
    const created = await store.createRun(client, { workflowId: workflow.id, triggerType, graph });
    await store.insertCompletedStep(client, { runId: created.id, node: trigger, output: triggerData });
    await store.insertPendingSteps(client, { runId: created.id, nodes: children });
    return created;
  });

  await publish({ type: 'run.started', workflowId: workflow.id, runId: run.id, triggerType });
  await enqueueSteps(run, children);
  await finishIfDone(run); // a trigger with nothing connected finishes straight away
  return run;
}

function buildContext(steps, trigger) {
  const outputs = Object.fromEntries(steps.filter((s) => s.status === 'success').map((s) => [s.node_id, s.output]));
  return { trigger: outputs[trigger.id] ?? {}, steps: outputs };
}

/** BullMQ processor for a single step. */
export async function processStep(job) {
  const { runId, nodeId } = job.data;
  const run = await store.getRun(runId);
  if (!run || run.status !== 'running') return { skipped: 'run is not running' };

  const graph = run.graph;
  const node = graph.nodes.find((n) => n.id === nodeId);
  const def = node && getNodeType(node.type);
  if (!def) {
    await store.failRun(runId, `Node ${nodeId} is missing from the workflow`);
    throw new UnrecoverableError(`Unknown node ${nodeId}`);
  }

  const existing = await store.getStep(runId, nodeId);
  if (existing?.status === 'success') {
    // Already done (job was re-delivered after a crash): make sure the children were queued, then stop.
    const children = getChildren(graph, nodeId, def.outputs.length > 1 ? existing.branch : null);
    await enqueueSteps(run, children, Number(existing.output?.delayMs) || 0);
    await finishIfDone(run);
    return { skipped: 'already completed' };
  }

  const attempt = job.attemptsMade + 1;
  await store.markStepRunning(runId, nodeId, attempt);
  await publish({ type: 'step.updated', workflowId: run.workflow_id, runId, nodeId, status: 'running', attempt });

  const steps = await store.getSteps(runId);
  const ctx = buildContext(steps, findTrigger(graph));
  const config = node.data?.config ?? {};

  let result;
  try {
    result = await def.execute({
      config,
      ctx,
      render: (value) => render(value, ctx),
      renderDeep: (value) => renderDeep(value, ctx),
    });
  } catch (err) {
    const final = err instanceof UnrecoverableError || attempt >= (job.opts.attempts ?? 1);
    await store.markStepFailure(runId, nodeId, { error: err.message, final });
    await publish({
      type: 'step.updated',
      workflowId: run.workflow_id,
      runId,
      nodeId,
      status: final ? 'failed' : 'retrying',
      attempt,
      error: err.message,
    });
    if (final) {
      await store.failRun(runId, `${def.label} (${nodeId}) failed: ${err.message}`);
      await publish({ type: 'run.finished', workflowId: run.workflow_id, runId, status: 'failed' });
    }
    throw err; // let BullMQ schedule the retry (or record the failure)
  }

  const output = result?.output ?? null;
  const branch = result?.branch ?? null;
  const delayMs = result?.delayMs ?? 0;
  const children = getChildren(graph, nodeId, def.outputs.length > 1 ? branch : null);

  // Children rows are written in the same transaction that marks this step done,
  // so there is never a moment where the run looks finished but still has work to do.
  await tx(async (client) => {
    await store.insertPendingSteps(client, { runId, nodes: children, delayMs });
    await store.markStepSuccess(client, { runId, nodeId, output, branch });
  });
  await publish({ type: 'step.updated', workflowId: run.workflow_id, runId, nodeId, status: 'success', attempt });

  await enqueueSteps(run, children, delayMs);
  await finishIfDone(run);
  return { nodeId, branch };
}

// ---------- schedules ----------

const schedulerId = (workflowId) => `schedule__${workflowId}`;

/** Keep BullMQ's job scheduler in step with the workflow: active + schedule trigger = scheduled. */
export async function syncSchedule(workflow) {
  const queue = getQueue();
  const trigger = findTrigger(workflow.graph ?? { nodes: [] });
  if (workflow.active && trigger?.type === 'scheduleTrigger') {
    await queue.upsertJobScheduler(
      schedulerId(workflow.id),
      { pattern: String(trigger.data?.config?.cron ?? '').trim() },
      { name: 'schedule', data: { workflowId: workflow.id } },
    );
  } else {
    await queue.removeJobScheduler(schedulerId(workflow.id));
  }
}

/** BullMQ processor for a scheduled trigger firing. */
export async function processSchedule(job) {
  const workflow = await store.getWorkflow(job.data.workflowId);
  if (!workflow || !workflow.active) {
    await getQueue().removeJobScheduler(schedulerId(job.data.workflowId));
    return { skipped: 'workflow inactive or deleted' };
  }
  const run = await startRun(workflow, { triggerType: 'schedule', triggerData: { firedAt: new Date().toISOString() } });
  return { runId: run.id };
}
