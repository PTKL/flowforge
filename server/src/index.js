import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { migrate, pool } from './db.js';
import { closeEvents } from './events.js';
import { closeQueue } from './queue.js';
import { attachRealtime } from './realtime.js';
import { startWorker } from './worker.js';

// PROCESS_ROLE decides what this process does, so the same image can run as API, worker or both.
const runApi = config.role === 'api' || config.role === 'all';
const runWorker = config.role === 'worker' || config.role === 'all';

await migrate();

const closers = [];

if (runApi) {
  const server = http.createServer(createApp());
  const realtime = attachRealtime(server);
  await new Promise((resolve) => server.listen(config.port, resolve));
  console.log(`[api] listening on http://localhost:${config.port}`);
  closers.push(() => realtime.close(), () => new Promise((resolve) => server.close(resolve)));
}

if (runWorker) {
  const worker = startWorker();
  closers.push(() => worker.close());
}

// Graceful shutdown: finish in-flight jobs, close connections, exit.
let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[${config.role}] ${signal} received, shutting down`);
  for (const close of closers.reverse()) await close().catch(() => {});
  await closeQueue().catch(() => {});
  await closeEvents().catch(() => {});
  await pool.end().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
