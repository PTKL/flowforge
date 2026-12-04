import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findTrigger, getChildren, validateGraph } from '../src/engine/graph.js';
import { templates } from '../src/templates.js';

const node = (id, type, config = {}) => ({ id, type, position: { x: 0, y: 0 }, data: { config } });
const edge = (source, target, sourceHandle) => ({ id: `${source}-${target}`, source, target, sourceHandle });

describe('graph validation', () => {
  test('the starter templates are valid', () => {
    for (const [name, tpl] of Object.entries(templates)) {
      assert.deepEqual(validateGraph(tpl.graph), [], `template ${name}`);
    }
  });

  test('requires exactly one trigger', () => {
    assert.match(validateGraph({ nodes: [node('l', 'log')], edges: [] }).join(), /Add a trigger/);
    const two = { nodes: [node('a', 'webhookTrigger'), node('b', 'webhookTrigger')], edges: [] };
    assert.match(validateGraph(two).join(), /only have one trigger/);
  });

  test('rejects nodes with two parents', () => {
    const graph = {
      nodes: [node('t', 'webhookTrigger'), node('a', 'log'), node('b', 'log'), node('c', 'log')],
      edges: [edge('t', 'a'), edge('t', 'b'), edge('a', 'c'), edge('b', 'c')],
    };
    assert.match(validateGraph(graph).join(), /more than one incoming/);
  });

  test('flags nodes that are not connected', () => {
    const graph = { nodes: [node('t', 'webhookTrigger'), node('lonely', 'log')], edges: [] };
    assert.match(validateGraph(graph).join(), /lonely is not connected/);
  });

  test('flags connections into the trigger', () => {
    const graph = { nodes: [node('t', 'webhookTrigger'), node('a', 'log')], edges: [edge('t', 'a'), edge('a', 't')] };
    assert.match(validateGraph(graph).join(), /connect into the trigger/);
  });

  test('runs each node type’s own checks', () => {
    const graph = { nodes: [node('t', 'webhookTrigger'), node('h', 'httpRequest', { url: '' })], edges: [edge('t', 'h')] };
    assert.match(validateGraph(graph).join(), /URL is required/);
  });

  test('condition edges must use the true/false outputs', () => {
    const graph = {
      nodes: [node('t', 'webhookTrigger'), node('c', 'condition', { operator: 'equals' }), node('a', 'log')],
      edges: [edge('t', 'c'), edge('c', 'a', 'maybe')],
    };
    assert.match(validateGraph(graph).join(), /unknown output "maybe"/);
  });
});

describe('graph traversal', () => {
  const graph = templates['lead-qualification'].graph;

  test('finds the trigger', () => {
    assert.equal(findTrigger(graph).id, 'webhookTrigger_1');
  });

  test('follows only the chosen branch', () => {
    assert.deepEqual(getChildren(graph, 'condition_1', 'true').map((n) => n.id), ['sendEmail_1']);
    assert.deepEqual(getChildren(graph, 'condition_1', 'false').map((n) => n.id), ['delay_1']);
    assert.deepEqual(getChildren(graph, 'setData_1').map((n) => n.id), ['condition_1']);
  });
});
