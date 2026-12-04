import { parseJsonField } from './util.js';

const OPERATORS = {
  equals: (a, b) => String(a) === String(b),
  not_equals: (a, b) => String(a) !== String(b),
  contains: (a, b) => String(a ?? '').toLowerCase().includes(String(b ?? '').toLowerCase()),
  not_contains: (a, b) => !String(a ?? '').toLowerCase().includes(String(b ?? '').toLowerCase()),
  greater_than: (a, b) => Number(a) > Number(b),
  less_than: (a, b) => Number(a) < Number(b),
  is_empty: (a) => a === undefined || a === null || String(a).trim() === '',
  is_not_empty: (a) => !(a === undefined || a === null || String(a).trim() === ''),
};

export const condition = {
  type: 'condition',
  label: 'If / Else',
  category: 'logic',
  description: 'Sends the run down the "true" or "false" branch.',
  fields: [
    { key: 'left', label: 'Value', type: 'text', placeholder: '{{trigger.body.plan}}', default: '' },
    { key: 'operator', label: 'Operator', type: 'select', options: Object.keys(OPERATORS), default: 'equals' },
    { key: 'right', label: 'Compare to', type: 'text', placeholder: 'pro', default: '' },
  ],
  outputs: ['true', 'false'],

  validate(config) {
    return OPERATORS[config.operator] ? [] : ['Pick an operator'];
  },

  async execute({ config, render }) {
    const left = render(config.left ?? '');
    const right = render(config.right ?? '');
    const result = OPERATORS[config.operator](left, right);
    return { output: { result, left, right }, branch: result ? 'true' : 'false' };
  },
};

const UNIT_MS = { seconds: 1000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
const MAX_DELAY_MS = 30 * UNIT_MS.days;

export const delay = {
  type: 'delay',
  label: 'Delay',
  category: 'logic',
  description: 'Pauses the run. The wait lives in Redis, so no worker is blocked and restarts are safe.',
  fields: [
    { key: 'amount', label: 'Wait for', type: 'number', default: 10 },
    { key: 'unit', label: 'Unit', type: 'select', options: Object.keys(UNIT_MS), default: 'seconds' },
  ],
  outputs: ['default'],

  validate(config) {
    const ms = Number(config.amount) * (UNIT_MS[config.unit] ?? 0);
    if (!(ms > 0)) return ['Delay must be greater than zero'];
    if (ms > MAX_DELAY_MS) return ['Delay can be at most 30 days'];
    return [];
  },

  async execute({ config }) {
    const delayMs = Number(config.amount) * UNIT_MS[config.unit];
    return {
      output: { delayMs, resumeAt: new Date(Date.now() + delayMs).toISOString() },
      delayMs,
    };
  },
};

export const setData = {
  type: 'setData',
  label: 'Set Data',
  category: 'logic',
  description: 'Build a new object from earlier data. Later steps read it as {{steps.<id>.<key>}}.',
  fields: [
    {
      key: 'values',
      label: 'Values (JSON)',
      type: 'json',
      default: '{\n  "fullName": "{{trigger.body.firstName}} {{trigger.body.lastName}}"\n}',
    },
  ],
  outputs: ['default'],

  validate(config) {
    const parsed = parseJsonField(config.values, {});
    if (parsed === undefined) return ['Values must be valid JSON'];
    if (typeof parsed !== 'object' || Array.isArray(parsed)) return ['Values must be a JSON object'];
    return [];
  },

  async execute({ config, renderDeep }) {
    return { output: renderDeep(parseJsonField(config.values, {})) };
  },
};
