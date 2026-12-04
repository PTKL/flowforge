import { httpRequest } from './httpRequest.js';
import { condition, delay, setData } from './logic.js';
import { log, sendEmail } from './messaging.js';
import { scheduleTrigger, webhookTrigger } from './triggers.js';

// Adding a node type = write one object with fields/validate/execute and list it here.
// The UI builds its palette and settings forms from GET /api/node-types, so no frontend change is needed.
const definitions = [webhookTrigger, scheduleTrigger, httpRequest, sendEmail, condition, delay, setData, log];

export const nodeTypes = Object.fromEntries(definitions.map((def) => [def.type, def]));

export function getNodeType(type) {
  return nodeTypes[type];
}

/** Defaults for a node's settings, taken from its field list. */
export function defaultConfig(type) {
  const def = nodeTypes[type];
  return Object.fromEntries((def?.fields ?? []).map((field) => [field.key, field.default ?? '']));
}

/** What the browser needs to render the palette and settings forms. */
export function publicNodeTypes() {
  return definitions.map(({ type, label, category, description, fields, outputs, isTrigger }) => ({
    type,
    label,
    category,
    description,
    fields,
    outputs,
    isTrigger: Boolean(isTrigger),
  }));
}
