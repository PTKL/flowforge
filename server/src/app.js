import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ZodError } from 'zod';
import { pool } from './db.js';
import authRoutes from './routes/auth.js';
import hookRoutes from './routes/hooks.js';
import workflowRoutes from './routes/workflows.js';

const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/api/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api', workflowRoutes);
  app.use('/hooks', hookRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // In production the API also serves the built React app.
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Express 5 forwards errors from async handlers here.
  app.use((err, req, res, _next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid request', errors: err.issues.map((i) => i.message) });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Body must be valid JSON' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, errors: err.errors });
    console.error('[api]', err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
