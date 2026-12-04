import IORedis from 'ioredis';
import { config } from './config.js';

/**
 * Connection options parsed from REDIS_URL. Queues and workers get options (not a shared client)
 * so BullMQ owns each connection and closes it on shutdown.
 * maxRetriesPerRequest: null is required by BullMQ workers for blocking commands.
 */
export function redisOptions() {
  const url = new URL(config.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

/** A plain client, used for pub/sub. */
export function createRedis() {
  return new IORedis(redisOptions());
}
