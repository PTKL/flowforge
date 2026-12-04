const env = process.env;

const DEV_SECRET = 'dev-only-secret-change-me';

export const config = {
  env: env.NODE_ENV ?? 'development',
  port: Number(env.PORT ?? 4000),
  // api = HTTP + websockets, worker = job processing, all = both in one process (local dev)
  role: env.PROCESS_ROLE ?? 'all',
  databaseUrl: env.DATABASE_URL ?? 'postgres://flowforge:flowforge@localhost:5432/flowforge',
  redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: env.JWT_SECRET ?? DEV_SECRET,
  queueName: env.QUEUE_NAME ?? 'flowforge',
  workerConcurrency: Number(env.WORKER_CONCURRENCY ?? 10),
  smtpUrl: env.SMTP_URL ?? '',
  mailFrom: env.MAIL_FROM ?? 'FlowForge <no-reply@flowforge.local>',
};

if (config.env === 'production' && config.jwtSecret === DEV_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}
