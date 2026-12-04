import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { validateGraph } from '../engine/graph.js';
import { publicNodeTypes } from '../engine/nodes/index.js';
import { startRun, syncSchedule } from '../engine/runner.js';
import * as store from '../store.js';
import { templateList, templates } from '../templates.js';

const router = Router();
router.use(requireAuth);

// zod strips anything React Flow adds (selected, measured, dragging...) before it reaches the database.
const nodeSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid node id'),
  type: z.string().max(64),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.object({ config: z.record(z.any()).default({}) }).default({ config: {} }),
});
const edgeSchema = z.object({
  id: z.string().max(200),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().nullable().optional(),
});
const graphSchema = z.object({
  nodes: z.array(nodeSchema).max(200),
  edges: z.array(edgeSchema).max(400),
});

const withErrors = (workflow) => ({ ...workflow, errors: validateGraph(workflow.graph) });

async function loadWorkflow(req, res) {
  const workflow = await store.getWorkflowForUser(req.params.id, req.user.id);
  if (!workflow) res.status(404).json({ error: 'Workflow not found' });
  return workflow;
}

/** Apply the schedule; if Redis/BullMQ rejects the cron, switch the workflow off and report why. */
async function applySchedule(workflow, req) {
  try {
    await syncSchedule(workflow);
    return null;
  } catch (err) {
    await store.updateWorkflow(workflow.id, req.user.id, { active: false });
    await syncSchedule({ ...workflow, active: false }).catch(() => {});
    return `Schedule rejected: ${err.message}`;
  }
}

router.get('/node-types', (req, res) => res.json(publicNodeTypes()));
router.get('/templates', (req, res) => res.json(templateList()));

router.get('/workflows', async (req, res) => {
  res.json(await store.listWorkflows(req.user.id));
});

router.post('/workflows', async (req, res) => {
  const { name, template } = z
    .object({ name: z.string().trim().min(1).max(120).optional(), template: z.string().default('blank') })
    .parse(req.body ?? {});
  const starter = templates[template] ?? templates.blank;
  const workflow = await store.createWorkflow(req.user.id, name ?? starter.name, structuredClone(starter.graph));
  res.status(201).json(withErrors(workflow));
});

router.get('/workflows/:id', async (req, res) => {
  const workflow = await loadWorkflow(req, res);
  if (workflow) res.json(withErrors(workflow));
});

router.put('/workflows/:id', async (req, res) => {
  const current = await loadWorkflow(req, res);
  if (!current) return;
  const body = z
    .object({ name: z.string().trim().min(1).max(120).optional(), graph: graphSchema.optional() })
    .parse(req.body);

  if (current.active && body.graph) {
    const errors = validateGraph(body.graph);
    if (errors.length) {
      return res.status(422).json({ error: 'Fix these before saving an active workflow, or deactivate it first.', errors });
    }
  }

  const updated = await store.updateWorkflow(current.id, req.user.id, body);
  const scheduleError = updated.active ? await applySchedule(updated, req) : null;
  if (scheduleError) return res.status(422).json({ error: scheduleError, errors: [scheduleError] });
  res.json(withErrors(updated));
});

router.post('/workflows/:id/activate', async (req, res) => {
  const current = await loadWorkflow(req, res);
  if (!current) return;
  const { active } = z.object({ active: z.boolean() }).parse(req.body);

  if (active) {
    const errors = validateGraph(current.graph);
    if (errors.length) return res.status(422).json({ error: 'Workflow has problems', errors });
  }
  const updated = await store.updateWorkflow(current.id, req.user.id, { active });
  const scheduleError = await applySchedule(updated, req);
  if (scheduleError) return res.status(422).json({ error: scheduleError, errors: [scheduleError] });
  res.json(withErrors(updated));
});

router.delete('/workflows/:id', async (req, res) => {
  const current = await loadWorkflow(req, res);
  if (!current) return;
  await syncSchedule({ ...current, active: false });
  await store.deleteWorkflow(current.id, req.user.id);
  res.status(204).end();
});

// Test run: works on drafts too, using a sample payload in place of a real webhook call.
router.post('/workflows/:id/run', async (req, res) => {
  const workflow = await loadWorkflow(req, res);
  if (!workflow) return;
  const payload = req.body?.payload ?? {};
  const run = await startRun(workflow, {
    triggerType: 'manual',
    triggerData: { body: payload, query: {}, headers: {}, receivedAt: new Date().toISOString() },
  });
  res.status(202).json({ runId: run.id });
});

router.get('/workflows/:id/runs', async (req, res) => {
  const workflow = await loadWorkflow(req, res);
  if (workflow) res.json(await store.listRuns(workflow.id));
});

router.get('/runs/:runId', async (req, res) => {
  const run = await store.getRunForUser(req.params.runId, req.user.id);
  if (!run) return res.status(404).json({ error: 'Run not found' });
  const { graph, ...rest } = run;
  res.json({ ...rest, steps: await store.getSteps(run.id) });
});

export default router;
