import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { UnrecoverableError } from 'bullmq';
import { getNodeType } from '../src/engine/nodes/index.js';
import { render, renderDeep } from '../src/engine/template.js';

function run(type, config, ctx = { trigger: {}, steps: {} }) {
  return getNodeType(type).execute({
    config,
    ctx,
    render: (v) => render(v, ctx),
    renderDeep: (v) => renderDeep(v, ctx),
  });
}

describe('condition node', () => {
  const ctx = { trigger: { body: { plan: 'pro', score: 72, note: '' } }, steps: {} };
  const cases = [
    ['equals', '{{trigger.body.plan}}', 'pro', 'true'],
    ['not_equals', '{{trigger.body.plan}}', 'pro', 'false'],
    ['contains', 'Hello World', 'world', 'true'],
    ['greater_than', '{{trigger.body.score}}', '50', 'true'],
    ['less_than', '{{trigger.body.score}}', '50', 'false'],
    ['is_empty', '{{trigger.body.note}}', '', 'true'],
    ['is_not_empty', '{{trigger.body.plan}}', '', 'true'],
  ];
  for (const [operator, left, right, branch] of cases) {
    test(`${operator} → ${branch}`, async () => {
      const result = await run('condition', { left, operator, right }, ctx);
      assert.equal(result.branch, branch);
    });
  }
});

describe('delay and set-data nodes', () => {
  test('delay converts units and returns delayMs for the scheduler', async () => {
    const result = await run('delay', { amount: 2, unit: 'minutes' });
    assert.equal(result.delayMs, 120_000);
  });

  test('delay rejects zero and huge values', () => {
    const { validate } = getNodeType('delay');
    assert.notDeepEqual(validate({ amount: 0, unit: 'seconds' }), []);
    assert.notDeepEqual(validate({ amount: 31, unit: 'days' }), []);
  });

  test('setData renders every value', async () => {
    const ctx = { trigger: { body: { first: 'Jane', last: 'Doe', n: 3 } }, steps: {} };
    const result = await run('setData', { values: '{"name":"{{trigger.body.first}} {{trigger.body.last}}","n":"{{trigger.body.n}}"}' }, ctx);
    assert.deepEqual(result.output, { name: 'Jane Doe', n: 3 });
  });
});

describe('HTTP request node', () => {
  let server;
  let base;
  before(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const status = Number(new URL(req.url, 'http://x').searchParams.get('status') ?? 200);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ method: req.method, received: body ? JSON.parse(body) : null }));
      });
    });
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  test('sends a rendered JSON body and parses the JSON response', async () => {
    const ctx = { trigger: { body: { email: 'a@b.com' } }, steps: {} };
    const result = await run('httpRequest', { method: 'POST', url: `${base}/`, headers: '{}', body: '{"email":"{{trigger.body.email}}"}' }, ctx);
    assert.equal(result.output.status, 200);
    assert.deepEqual(result.output.data.received, { email: 'a@b.com' });
  });

  test('5xx is a normal (retryable) error', async () => {
    await assert.rejects(
      run('httpRequest', { method: 'GET', url: `${base}/?status=503` }),
      (err) => !(err instanceof UnrecoverableError) && /503/.test(err.message),
    );
  });

  test('4xx is unrecoverable, so it is not retried', async () => {
    await assert.rejects(run('httpRequest', { method: 'GET', url: `${base}/?status=404` }), UnrecoverableError);
  });
});
