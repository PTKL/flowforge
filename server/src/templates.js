// Starter workflows offered when creating a new one.

const node = (id, type, x, y, config = {}) => ({ id, type, position: { x, y }, data: { config } });
const edge = (source, target, sourceHandle = null) => ({
  id: `e_${source}_${target}`,
  source,
  target,
  ...(sourceHandle ? { sourceHandle } : {}),
});

export const templates = {
  blank: {
    name: 'Untitled workflow',
    description: 'Just a webhook trigger. Build from scratch.',
    graph: { nodes: [node('webhookTrigger_1', 'webhookTrigger', 300, 60)], edges: [] },
  },

  'lead-qualification': {
    name: 'Lead qualification',
    description: 'Webhook → normalise lead → If plan is "pro" email sales, else wait and log a nurture step.',
    graph: {
      nodes: [
        node('webhookTrigger_1', 'webhookTrigger', 300, 40),
        node('setData_1', 'setData', 300, 170, {
          values: '{\n  "name": "{{trigger.body.firstName}} {{trigger.body.lastName}}",\n  "email": "{{trigger.body.email}}",\n  "plan": "{{trigger.body.plan}}"\n}',
        }),
        node('condition_1', 'condition', 300, 300, {
          left: '{{steps.setData_1.plan}}',
          operator: 'equals',
          right: 'pro',
        }),
        node('sendEmail_1', 'sendEmail', 80, 450, {
          to: 'sales@example.com',
          subject: 'Hot lead: {{steps.setData_1.name}}',
          body: '{{steps.setData_1.name}} ({{steps.setData_1.email}}) signed up for the pro plan. Call them today.',
          retries: 3,
        }),
        node('delay_1', 'delay', 520, 450, { amount: 5, unit: 'seconds' }),
        node('log_1', 'log', 520, 580, { message: 'Added {{steps.setData_1.email}} to the nurture sequence' }),
      ],
      edges: [
        edge('webhookTrigger_1', 'setData_1'),
        edge('setData_1', 'condition_1'),
        edge('condition_1', 'sendEmail_1', 'true'),
        edge('condition_1', 'delay_1', 'false'),
        edge('delay_1', 'log_1'),
      ],
    },
  },
};

export const templateList = () =>
  Object.entries(templates).map(([id, { name, description }]) => ({ id, name, description }));
