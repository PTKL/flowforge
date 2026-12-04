import { Queue } from 'bullmq';
import { config } from './config.js';
import { redisOptions } from './redis.js';

let queue;

export function getQueue() {
  queue ??= new Queue(config.queueName, {
    connection: redisOptions(),
    defaultJobOptions: {
      removeOnComplete: { age: 3600, count: 5000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });
  return queue;
}

export async function closeQueue() {
  if (queue) await queue.close();
  queue = undefined;
}
