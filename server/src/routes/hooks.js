import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { findTrigger } from '../engine/graph.js';
import { startRun } from '../engine/runner.js';
import * as store from '../store.js';

const router = Router();

// Public endpoint, so it gets its own limit per IP.
const limiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });

const KEEP_HEADERS = ['content-type', 'user-agent', 'x-request-id'];

router.all('/:token', limiter, async (req, res) => {
  const workflow = await store.getWorkflowByToken(req.params.token);
  if (!workflow) return res.status(404).json({ error: 'Unknown webhook' });
  if (!workflow.active) return res.status(409).json({ error: 'Workflow is not active' });
  if (findTrigger(workflow.graph)?.type !== 'webhookTrigger') {
    return res.status(409).json({ error: 'Workflow is not triggered by a webhook' });
  }

  const headers = Object.fromEntries(KEEP_HEADERS.filter((h) => req.headers[h]).map((h) => [h, req.headers[h]]));
  const run = await startRun(workflow, {
    triggerType: 'webhook',
    triggerData: {
      method: req.method,
      body: req.body ?? {},
      query: req.query ?? {},
      headers,
      receivedAt: new Date().toISOString(),
    },
  });

  // 202: accepted, the work happens in the background.
  res.status(202).json({ runId: run.id });
});

export default router;
