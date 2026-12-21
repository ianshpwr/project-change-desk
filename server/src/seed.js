import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { openDb } from './db.js';
import { loadConfig } from './config.js';

const DEFAULT_SETTINGS = { requireCommentOnApprove: false, requireCommentOnReject: true };

// Idempotent. Onboarding an organisation = adding an entry to config/organisations.json and re-running this.
export function seed(db, orgs, password) {
  const hash = bcrypt.hashSync(password, 10);
  for (const o of orgs) {
    const settings = JSON.stringify({ ...DEFAULT_SETTINGS, ...(o.approval || {}) });
    db.prepare(`INSERT INTO organisations (slug, name, primary_color, settings) VALUES (?,?,?,?)
      ON CONFLICT(slug) DO UPDATE SET name=excluded.name, primary_color=excluded.primary_color, settings=excluded.settings`)
      .run(o.slug, o.name, o.primaryColor || '#0f766e', settings);
    const { id: orgId } = db.prepare('SELECT id FROM organisations WHERE slug=?').get(o.slug);
    for (const p of o.projects || []) {
      db.prepare('INSERT OR IGNORE INTO projects (org_id, name) VALUES (?,?)').run(orgId, p);
    }
    for (const u of o.users || []) {
      db.prepare('INSERT OR IGNORE INTO users (org_id,email,name,role,department,password_hash) VALUES (?,?,?,?,?,?)')
        .run(orgId, u.email.toLowerCase(), u.name, u.role, u.department, hash);
    }
  }
}

export function loadOrgConfig(path = join(import.meta.dirname, '..', '..', 'config', 'organisations.json')) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = loadConfig();
  const db = openDb(cfg.databasePath);
  const orgs = loadOrgConfig();
  seed(db, orgs, cfg.seedPassword);
  console.log(`Seeded ${orgs.length} organisation(s): ${orgs.map((o) => o.slug).join(', ')}`);
}
