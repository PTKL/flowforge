export const webhookTrigger = {
  type: 'webhookTrigger',
  label: 'Webhook',
  category: 'trigger',
  isTrigger: true,
  description: 'Starts the workflow when a request hits its unique URL.',
  fields: [],
  outputs: ['default'],
  validate: () => [],
};

const CRON = /^(\S+\s+){4,5}\S+$/;

export const scheduleTrigger = {
  type: 'scheduleTrigger',
  label: 'Schedule',
  category: 'trigger',
  isTrigger: true,
  description: 'Starts the workflow on a cron schedule.',
  fields: [
    {
      key: 'cron',
      label: 'Cron expression',
      type: 'text',
      placeholder: '*/15 * * * *',
      help: 'Standard cron. "*/15 * * * *" = every 15 minutes, "0 9 * * 1-5" = 9am on weekdays (UTC).',
      default: '*/15 * * * *',
    },
  ],
  outputs: ['default'],
  validate: (config) => (CRON.test(String(config.cron ?? '').trim()) ? [] : ['Enter a valid cron expression']),
};
