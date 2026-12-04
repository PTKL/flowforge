import { UnrecoverableError, Worker } from 'bullmq';
import { config } from './config.js';
import { processSchedule, processStep } from './engine/runner.js';
import { redisOptions } from './redis.js';

export function startWorker() {
  const worker = new Worker(
    config.queueName,
    async (job) => {
      if (job.name === 'step') return processStep(job);
      if (job.name === 'schedule') return processSchedule(job);
      throw new Error(`Unknown job type "${job.name}"`);
    },
    { connection: redisOptions(), concurrency: config.workerConcurrency },
  );

  worker.on('failed', (job, err) => {
    const left = err instanceof UnrecoverableError ? 0 : (job?.opts.attempts ?? 1) - (job?.attemptsMade ?? 0);
    console.warn(`[worker] ${job?.name} ${job?.id} failed: ${err.message}${left > 0 ? ` (will retry, ${left} left)` : ' (final)'}`);
  });
  worker.on('error', (err) => console.error('[worker] error:', err.message));

  console.log(`[worker] processing "${config.queueName}" with concurrency ${config.workerConcurrency}`);
  return worker;
}
