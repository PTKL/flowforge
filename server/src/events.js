import { createRedis } from './redis.js';

// Workers can run as separate processes (or machines), so they publish run events to Redis
// and every API instance relays them to the browsers that are watching.
const CHANNEL = 'flowforge:events';

let publisher;

export async function publish(event) {
  try {
    publisher ??= createRedis();
    await publisher.publish(CHANNEL, JSON.stringify({ ...event, at: new Date().toISOString() }));
  } catch (err) {
    // Live updates are best-effort; a lost event must never fail a workflow step.
    console.warn('[events] publish failed:', err.message);
  }
}

export function subscribe(handler) {
  const subscriber = createRedis();
  subscriber.subscribe(CHANNEL);
  subscriber.on('message', (_channel, message) => {
    try {
      handler(JSON.parse(message));
    } catch (err) {
      console.warn('[events] bad message:', err.message);
    }
  });
  return subscriber;
}

export async function closeEvents() {
  if (publisher) await publisher.quit();
  publisher = undefined;
}
