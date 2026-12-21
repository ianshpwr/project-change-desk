import { randomBytes } from 'node:crypto';

try { process.loadEnvFile(); } catch { /* no .env file: rely on real environment */ }

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET is required in production');
  return {
    port: Number(env.PORT) || 3000,
    databasePath: env.DATABASE_PATH || './data/app.sqlite',
    jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'), // dev only: sessions reset on restart
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
    seedPassword: env.SEED_PASSWORD || 'demo1234',
    ai: {
      mode: env.AI_MODE || 'openrouter',
      apiKey: env.OPENROUTER_API_KEY || '',
      model: env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
      timeoutMs: Number(env.AI_TIMEOUT_MS) || 30000,
      maxRunsPerOrgPerDay: Number(env.AI_MAX_RUNS_PER_ORG_PER_DAY) || 20,
    },
  };
}
