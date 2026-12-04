import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { getPath, render, renderDeep } from '../src/engine/template.js';

const ctx = {
  trigger: { body: { email: 'jane@example.com', age: 31, tags: ['a', 'b'], address: { city: 'Pune' } } },
  steps: { http_1: { status: 200, data: { items: [{ id: 7 }] } } },
};

describe('template engine', () => {
  test('reads nested paths and array indexes', () => {
    assert.equal(getPath(ctx, 'trigger.body.address.city'), 'Pune');
    assert.equal(getPath(ctx, 'steps.http_1.data.items[0].id'), 7);
    assert.equal(getPath(ctx, 'steps.missing.value'), undefined);
  });

  test('a lone token keeps the original type', () => {
    assert.equal(render('{{trigger.body.age}}', ctx), 31);
    assert.deepEqual(render('{{ trigger.body.tags }}', ctx), ['a', 'b']);
  });

  test('tokens inside text are interpolated', () => {
    assert.equal(render('Hi {{trigger.body.email}} ({{trigger.body.age}})', ctx), 'Hi jane@example.com (31)');
    assert.equal(render('Tags: {{trigger.body.tags}}', ctx), 'Tags: ["a","b"]');
  });

  test('missing values render as empty text', () => {
    assert.equal(render('x={{trigger.body.nope}}', ctx), 'x=');
  });

  test('renderDeep walks objects and arrays', () => {
    const out = renderDeep({ to: '{{trigger.body.email}}', list: ['{{steps.http_1.status}}', 'plain'], n: 5 }, ctx);
    assert.deepEqual(out, { to: 'jane@example.com', list: [200, 'plain'], n: 5 });
  });
});
