import { Braces, Clock, GitBranch, Globe, Mail, ScrollText, Timer, Webhook } from 'lucide-react';

// Visual identity per node type. Unknown types still render with a neutral style.
const META = {
  webhookTrigger: { icon: Webhook, color: '#f59e0b' },
  scheduleTrigger: { icon: Clock, color: '#f59e0b' },
  httpRequest: { icon: Globe, color: '#38bdf8' },
  sendEmail: { icon: Mail, color: '#38bdf8' },
  log: { icon: ScrollText, color: '#38bdf8' },
  condition: { icon: GitBranch, color: '#c084fc' },
  delay: { icon: Timer, color: '#c084fc' },
  setData: { icon: Braces, color: '#c084fc' },
};

export const metaFor = (type) => META[type] ?? { icon: Braces, color: '#94a3b8' };

export const CATEGORY_LABELS = { trigger: 'Triggers', action: 'Actions', logic: 'Logic' };

const clip = (text, max = 38) => {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

/** One-line description shown on the node card. */
export function summarize(type, config = {}) {
  switch (type) {
    case 'webhookTrigger':
      return 'On HTTP request';
    case 'scheduleTrigger':
      return `Cron ${config.cron || '—'}`;
    case 'httpRequest':
      return config.url ? `${config.method ?? 'GET'} ${clip(config.url, 30)}` : 'Set a URL';
    case 'sendEmail':
      return config.to ? `To ${clip(config.to, 30)}` : 'Set a recipient';
    case 'condition':
      return config.left ? clip(`${config.left} ${config.operator} ${config.right ?? ''}`) : 'Set a condition';
    case 'delay':
      return `Wait ${config.amount ?? '?'} ${config.unit ?? ''}`;
    case 'setData': {
      try {
        return clip(`Set ${Object.keys(JSON.parse(config.values || '{}')).join(', ') || 'nothing'}`);
      } catch {
        return 'Invalid JSON';
      }
    }
    case 'log':
      return config.message ? clip(config.message) : 'Write a message';
    default:
      return '';
  }
}
