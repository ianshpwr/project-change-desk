import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { authenticate } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { projectRoutes } from './routes/projects.js';
import { changeRoutes } from './routes/changes.js';

/** App factory: db, config and AI client are injected so tests can use an in-memory DB and a fake AI. */
export function createApp({ db, cfg, ai, rateLimits = true }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const ctx = { db, cfg, ai };
  const api = express.Router();
  if (rateLimits) {
    api.use('/auth/login', rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many login attempts' } }));
    api.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));
  }
  api.use('/auth', authRoutes(ctx));
  api.use(authenticate(db, cfg)); // everything below requires a session
  api.use('/projects', projectRoutes(ctx));
  api.use('/', changeRoutes(ctx));
  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  const dist = join(import.meta.dirname, '..', '..', 'client', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (req, res) => res.sendFile(join(dist, 'index.html')));
  }

  // Last-resort handler: never leak internals, never crash the process.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large' });
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
