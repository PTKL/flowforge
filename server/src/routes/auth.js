import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { hashPassword, requireAuth, signToken, verifyPassword } from '../auth.js';
import * as store from '../store.js';

const router = Router();

const credentials = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

// Slow down password guessing.
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: 'draft-7', legacyHeaders: false });

router.post('/register', limiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  if (await store.findUserByEmail(email)) return res.status(409).json({ error: 'That email is already registered' });
  const user = await store.createUser(email, await hashPassword(password));
  res.status(201).json({ token: signToken(user), user: { id: user.id, email: user.email } });
});

router.post('/login', limiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const user = await store.findUserByEmail(email);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  res.json({ token: signToken(user), user: { id: user.id, email: user.email } });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

export default router;
