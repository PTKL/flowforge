import { UnrecoverableError } from 'bullmq';
import { parseJsonField } from './util.js';

const MAX_BODY_CHARS = 20_000;

export const httpRequest = {
  type: 'httpRequest',
  label: 'HTTP Request',
  category: 'action',
  retryable: true,
  description: 'Call any API. 5xx, 429 and network errors are retried with backoff; other 4xx fail fast.',
  fields: [
    { key: 'method', label: 'Method', type: 'select', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], default: 'GET' },
    { key: 'url', label: 'URL', type: 'text', placeholder: 'https://api.example.com/users/{{trigger.body.id}}', default: '' },
    { key: 'headers', label: 'Headers (JSON)', type: 'json', default: '{}' },
    { key: 'body', label: 'Body', type: 'textarea', placeholder: '{"email": "{{trigger.body.email}}"}', default: '' },
    { key: 'timeoutMs', label: 'Timeout (ms)', type: 'number', default: 10000 },
    { key: 'retries', label: 'Retries', type: 'number', default: 3, help: 'Extra attempts after a retryable failure.' },
  ],
  outputs: ['default'],

  validate(config) {
    const errors = [];
    if (!String(config.url ?? '').trim()) errors.push('URL is required');
    if (parseJsonField(config.headers, {}) === undefined) errors.push('Headers must be valid JSON');
    return errors;
  },

  async execute({ config, renderDeep }) {
    const method = config.method ?? 'GET';
    const url = renderDeep(config.url);
    const headers = renderDeep(parseJsonField(config.headers, {}));

    let body;
    if (config.body && method !== 'GET') {
      const asJson = parseJsonField(config.body, undefined);
      if (asJson !== undefined) {
        body = JSON.stringify(renderDeep(asJson));
        headers['content-type'] ??= 'application/json';
      } else {
        body = renderDeep(config.body);
      }
    }

    const timeoutMs = Number(config.timeoutMs) || 10000;
    let response;
    try {
      response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      // Network error or timeout: worth retrying.
      const reason = err.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : (err.cause?.code ?? err.cause?.message ?? err.message);
      throw new Error(`Request to ${url} failed: ${reason}`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    let data = await response.text();
    if (contentType.includes('application/json')) {
      try {
        data = JSON.parse(data);
      } catch {
        /* keep text */
      }
    } else if (data.length > MAX_BODY_CHARS) {
      data = `${data.slice(0, MAX_BODY_CHARS)}… (truncated)`;
    }

    if (response.status >= 500 || response.status === 429) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    if (response.status >= 400) {
      // The request itself is wrong; retrying will not help.
      throw new UnrecoverableError(`HTTP ${response.status} from ${url}`);
    }

    return { output: { status: response.status, data } };
  },
};
