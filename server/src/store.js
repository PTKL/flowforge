import crypto from 'node:crypto';
import { json, query } from './db.js';

// All SQL lives here so routes and the engine read like plain logic.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID.test(value);

const one = async (sql, params) => (await query(sql, params)).rows[0] ?? null;
const many = async (sql, params) => (await query(sql, params)).rows;

// ---------- users ----------

export const createUser = (email, passwordHash) =>
  one('INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at', [email, passwordHash]);

export const findUserByEmail = (email) => one('SELECT * FROM users WHERE email = $1', [email]);

// ---------- workflows ----------

export const listWorkflows = (userId) =>
  many(
    `SELECT w.id, w.name, w.active, w.created_at, w.updated_at,
            jsonb_array_length(w.graph->'nodes') AS node_count,
            last.status AS last_run_status, last.started_at AS last_run_at,
            (SELECT count(*)::int FROM runs r WHERE r.workflow_id = w.id) AS run_count
       FROM workflows w
       LEFT JOIN LATERAL (
         SELECT status, started_at FROM runs WHERE workflow_id = w.id ORDER BY started_at DESC LIMIT 1
       ) last ON true
      WHERE w.user_id = $1
      ORDER BY w.updated_at DESC`,
    [userId],
  );

export const createWorkflow = (userId, name, graph) =>
  one(
    `INSERT INTO workflows (user_id, name, graph, webhook_token)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [userId, name, json(graph), crypto.randomBytes(18).toString('base64url')],
  );

export const getWorkflowForUser = (id, userId) =>
  isUuid(id) ? one('SELECT * FROM workflows WHERE id = $1 AND user_id = $2', [id, userId]) : null;

export const getWorkflow = (id) => (isUuid(id) ? one('SELECT * FROM workflows WHERE id = $1', [id]) : null);

export const getWorkflowByToken = (token) => one('SELECT * FROM workflows WHERE webhook_token = $1', [token]);

export const updateWorkflow = (id, userId, { name, graph, active }) =>
  one(
    `UPDATE workflows
        SET name = COALESCE($3, name),
            graph = COALESCE($4::jsonb, graph),
            active = COALESCE($5, active),
            updated_at = now()
      WHERE id = $1 AND user_id = $2
      RETURNING *`,
    [id, userId, name ?? null, graph ? json(graph) : null, active ?? null],
  );

export const deleteWorkflow = (id, userId) =>
  one('DELETE FROM workflows WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);

// ---------- runs ----------

export const createRun = (db, { workflowId, triggerType, graph }) =>
  db
    .query('INSERT INTO runs (workflow_id, trigger_type, graph) VALUES ($1, $2, $3) RETURNING *', [
      workflowId,
      triggerType,
      json(graph),
    ])
    .then((r) => r.rows[0]);

export const getRun = (id) => (isUuid(id) ? one('SELECT * FROM runs WHERE id = $1', [id]) : null);

export const getRunForUser = (id, userId) =>
  isUuid(id)
    ? one(
        `SELECT r.* FROM runs r JOIN workflows w ON w.id = r.workflow_id
          WHERE r.id = $1 AND w.user_id = $2`,
        [id, userId],
      )
    : null;

export const listRuns = (workflowId, limit = 30) =>
  many(
    `SELECT id, status, trigger_type, error, started_at, finished_at
       FROM runs WHERE workflow_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [workflowId, limit],
  );

/** Mark the run failed (once) and skip anything that was still waiting to run. */
export async function failRun(runId, error) {
  const run = await one(
    `UPDATE runs SET status = 'failed', error = $2, finished_at = now()
      WHERE id = $1 AND status = 'running' RETURNING *`,
    [runId, error],
  );
  await query(
    `UPDATE steps SET status = 'skipped', finished_at = now()
      WHERE run_id = $1 AND status IN ('queued', 'waiting')`,
    [runId],
  );
  return run;
}

/**
 * Finish the run if no step is still pending. A single statement, so two workers finishing the
 * last two branches at the same moment cannot both "win" or both miss it.
 */
export const finishRunIfDone = (runId) =>
  one(
    `UPDATE runs SET status = 'success', finished_at = now()
      WHERE id = $1 AND status = 'running'
        AND NOT EXISTS (
          SELECT 1 FROM steps WHERE run_id = $1 AND status IN ('queued', 'waiting', 'running', 'retrying')
        )
      RETURNING *`,
    [runId],
  );

// ---------- steps ----------

export const getSteps = (runId) =>
  many(
    `SELECT node_id, node_type, status, attempts, output, branch, error, scheduled_for, started_at, finished_at
       FROM steps WHERE run_id = $1 ORDER BY id`,
    [runId],
  );

export const getStep = (runId, nodeId) => one('SELECT * FROM steps WHERE run_id = $1 AND node_id = $2', [runId, nodeId]);

export const insertCompletedStep = (db, { runId, node, output }) =>
  db.query(
    `INSERT INTO steps (run_id, node_id, node_type, status, attempts, output, started_at, finished_at)
     VALUES ($1, $2, $3, 'success', 1, $4, now(), now())`,
    [runId, node.id, node.type, json(output)],
  );

/** Create rows for steps about to be queued. ON CONFLICT makes a repeated call harmless. */
export async function insertPendingSteps(db, { runId, nodes, delayMs = 0 }) {
  for (const node of nodes) {
    await db.query(
      `INSERT INTO steps (run_id, node_id, node_type, status, scheduled_for)
       VALUES ($1, $2, $3, $4, now() + ($5::int * interval '1 millisecond'))
       ON CONFLICT (run_id, node_id) DO NOTHING`,
      [runId, node.id, node.type, delayMs > 0 ? 'waiting' : 'queued', delayMs],
    );
  }
}

export const markStepRunning = (runId, nodeId, attempt) =>
  query(
    `UPDATE steps SET status = 'running', attempts = $3, started_at = COALESCE(started_at, now()), error = NULL
      WHERE run_id = $1 AND node_id = $2`,
    [runId, nodeId, attempt],
  );

export const markStepSuccess = (db, { runId, nodeId, output, branch }) =>
  db.query(
    `UPDATE steps SET status = 'success', output = $3, branch = $4, finished_at = now()
      WHERE run_id = $1 AND node_id = $2`,
    [runId, nodeId, json(output), branch],
  );

export const markStepFailure = (runId, nodeId, { error, final }) =>
  query(
    `UPDATE steps SET status = $3, error = $4, finished_at = CASE WHEN $3 = 'failed' THEN now() ELSE NULL END
      WHERE run_id = $1 AND node_id = $2`,
    [runId, nodeId, final ? 'failed' : 'retrying', error],
  );
