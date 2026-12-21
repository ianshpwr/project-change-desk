import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createAiClient } from './ai.js';
import { seed, loadOrgConfig } from './seed.js';

const cfg = loadConfig();
const db = openDb(cfg.databasePath);
seed(db, loadOrgConfig(), cfg.seedPassword); // idempotent; picks up newly configured organisations
const ai = createAiClient(cfg.ai);
if (cfg.ai.mode !== 'mock' && !cfg.ai.apiKey) console.warn('WARNING: OPENROUTER_API_KEY not set — AI comparisons will fail (and can be retried once set).');
createApp({ db, cfg, ai }).listen(cfg.port, () => console.log(`Project Change Desk on http://localhost:${cfg.port} (AI: ${ai.model})`));
