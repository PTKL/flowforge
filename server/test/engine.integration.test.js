import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

// End-to-end through the real stack: HTTP API → Postgres → BullMQ/Redis → worker → Postgres.
// Needs DATABASE_URL and REDIS_URL (CI provides both as services).
const enabled = Boolean(process.env.DATABASE_URL && process.env.REDIS_URL);

describe('workflow engine (integration)', { skip: !enabled && 'set DATABASE_URL and REDIS_URL to run' }, () => {
  let request;
  let worker;
  let mods;
  let token;

  const auth = (req) => req.set('authorization', `Bearer ${token}`);

  async function waitForRun(runId, timeoutMs = 15000) {
    const started = Date.now();
    for (;;) {
      const res = await auth(request.get(`/api/runs/${runId}`));
      if (res.body.status !== 'running') return res.body;
      if (Date.now() - started > timeoutMs) throw new Error(`run ${runId} still running`);
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  before(async () => {
    process.env.QUEUE_NAME = `flowforge-test-${process.pid}`;
    const supertest = (await import('supertest')).default;
    mods = {
      app: await import('../src/app.js'),
      db: await import('../src/db.js'),
      worker: await import('../src/worker.js'),
      queue: await import('../src/queue.js'),
      events: await import('../src/events.js'),
    };
    await mods.db.migrate();
    worker = mods.worker.startWorker();
    request = supertest(mods.app.createApp());

    const email = `test-${Date.now()}@example.com`;
    const res = await request.post('/api/auth/register').send({ email, password: 'password123' });
    assert.equal(res.status, 201);
    token = res.body.token;
  });

  after(async () => {
    await worker?.close();
    await mods?.queue.getQueue().obliterate({ force: true });
    await mods?.queue.closeQueue();
    await mods?.events.closeEvents();
    await mods?.db.pool.end();
  });

  test('rejects requests without a token', async () => {
    const res = await request.get('/api/workflows');
    assert.equal(res.status, 401);
  });

  test('webhook run follows the "true" branch', async () => {
    const wf = (await auth(request.post('/api/workflows')).send({ template: 'lead-qualification' })).body;
    const inactive = await request.post(`/hooks/${wf.webhook_token}`).send({});
    assert.equal(inactive.status, 409, 'inactive workflows refuse webhooks');

    assert.equal((await auth(request.post(`/api/workflows/${wf.id}/activate`)).send({ active: true })).status, 200);
    const hook = await request
      .post(`/hooks/${wf.webhook_token}`)
      .send({ firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com', plan: 'pro' });
    assert.equal(hook.status, 202);

    const run = await waitForRun(hook.body.runId);
    assert.equal(run.status, 'success');
    const steps = Object.fromEntries(run.steps.map((s) => [s.node_id, s]));
    assert.equal(steps.setData_1.output.name, 'Jane Doe');
    assert.equal(steps.condition_1.branch, 'true');
    assert.equal(steps.sendEmail_1.output.subject, 'Hot lead: Jane Doe');
    assert.equal(steps.delay_1, undefined, 'the false branch never ran');
  });

  test('delay branch resumes after the wait', async () => {
    const wf = (await auth(request.post('/api/workflows')).send({ template: 'lead-qualification' })).body;
    wf.graph.nodes.find((n) => n.id === 'delay_1').data.config.amount = 1;
    assert.equal((await auth(request.put(`/api/workflows/${wf.id}`)).send({ graph: wf.graph })).status, 200);

    const started = Date.now();
    const res = await auth(request.post(`/api/workflows/${wf.id}/run`)).send({ payload: { email: 'sam@example.com', plan: 'free' } });
    const run = await waitForRun(res.body.runId);
    assert.equal(run.status, 'success');
    assert.ok(Date.now() - started >= 1000, 'waited at least the delay');
    const log = run.steps.find((s) => s.node_id === 'log_1');
    assert.equal(log.output.message, 'Added sam@example.com to the nurture sequence');
  });

  test('a failing step fails the run and records the error', async () => {
    const graph = {
      nodes: [
        { id: 'webhookTrigger_1', type: 'webhookTrigger', position: { x: 0, y: 0 }, data: { config: {} } },
        {
          id: 'httpRequest_1',
          type: 'httpRequest',
          position: { x: 0, y: 100 },
          data: { config: { method: 'GET', url: 'http://127.0.0.1:1/unreachable', retries: 0, timeoutMs: 1000 } },
        },
        { id: 'log_1', type: 'log', position: { x: 0, y: 200 }, data: { config: { message: 'never' } } },
      ],
      edges: [
        { id: 'e1', source: 'webhookTrigger_1', target: 'httpRequest_1' },
        { id: 'e2', source: 'httpRequest_1', target: 'log_1' },
      ],
    };
    const wf = (await auth(request.post('/api/workflows')).send({ name: 'Broken API' })).body;
    await auth(request.put(`/api/workflows/${wf.id}`)).send({ graph });

    const res = await auth(request.post(`/api/workflows/${wf.id}/run`)).send({ payload: {} });
    const run = await waitForRun(res.body.runId);
    assert.equal(run.status, 'failed');
    assert.match(run.error, /HTTP Request/);
    assert.equal(run.steps.find((s) => s.node_id === 'httpRequest_1').status, 'failed');
    assert.equal(run.steps.find((s) => s.node_id === 'log_1'), undefined);
  });

  test("users cannot see each other's workflows", async () => {
    const mine = (await auth(request.post('/api/workflows')).send({})).body;
    const other = await request.post('/api/auth/register').send({ email: `other-${Date.now()}@example.com`, password: 'password123' });
    const res = await request.get(`/api/workflows/${mine.id}`).set('authorization', `Bearer ${other.body.token}`);
    assert.equal(res.status, 404);
  });
});
