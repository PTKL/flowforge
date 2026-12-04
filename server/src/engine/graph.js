import { getNodeType } from './nodes/index.js';

/*
 * A workflow is a tree rooted at one trigger: nodes can branch (If / Else, or several children)
 * but every node has at most one parent. That keeps execution easy to reason about:
 * a node runs exactly once, after its parent succeeds.
 */

export function findTrigger(graph) {
  return graph.nodes.find((node) => getNodeType(node.type)?.isTrigger);
}

/** Children of a node. For branching nodes, only edges leaving the chosen handle are followed. */
export function getChildren(graph, nodeId, branch = null) {
  const ids = graph.edges
    .filter((edge) => edge.source === nodeId)
    .filter((edge) => branch === null || (edge.sourceHandle ?? 'default') === branch)
    .map((edge) => edge.target);
  return graph.nodes.filter((node) => ids.includes(node.id));
}

/** Returns a list of human-readable problems. Empty list = the workflow can run. */
export function validateGraph(graph) {
  const errors = [];
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const byId = new Map();

  for (const node of nodes) {
    if (byId.has(node.id)) errors.push(`Duplicate node id "${node.id}"`);
    byId.set(node.id, node);
    const def = getNodeType(node.type);
    if (!def) {
      errors.push(`Unknown node type "${node.type}"`);
      continue;
    }
    for (const problem of def.validate(node.data?.config ?? {})) {
      errors.push(`${def.label} (${node.id}): ${problem}`);
    }
  }

  const triggers = nodes.filter((node) => getNodeType(node.type)?.isTrigger);
  if (triggers.length === 0) errors.push('Add a trigger (Webhook or Schedule)');
  if (triggers.length > 1) errors.push('A workflow can only have one trigger');

  const parents = new Map();
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) {
      errors.push(`Connection ${edge.id} points to a missing node`);
      continue;
    }
    if (getNodeType(target.type)?.isTrigger) errors.push(`Nothing can connect into the trigger (${target.id})`);
    if (parents.has(target.id)) errors.push(`${target.id} has more than one incoming connection`);
    parents.set(target.id, source.id);

    const outputs = getNodeType(source.type)?.outputs ?? ['default'];
    const handle = edge.sourceHandle ?? 'default';
    if (!outputs.includes(handle)) errors.push(`Connection from ${source.id} uses unknown output "${handle}"`);
  }

  // Every node must be reachable from the trigger; walking from the root also catches cycles.
  if (triggers.length === 1) {
    const seen = new Set();
    const stack = [triggers[0].id];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) {
        errors.push('Workflow contains a loop');
        break;
      }
      seen.add(id);
      for (const edge of edges) if (edge.source === id) stack.push(edge.target);
    }
    for (const node of nodes) {
      if (!seen.has(node.id)) errors.push(`${node.id} is not connected to the trigger`);
    }
  }

  return [...new Set(errors)];
}
