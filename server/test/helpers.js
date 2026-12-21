import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed, loadOrgConfig } from '../src/seed.js';
import { loadConfig } from '../src/config.js';

export const PASSWORD = 'test-pass-123';
export const V1 = 'Project: Cedar Heights (fictional). Entrance facade: limestone. Clubhouse area: 1,200 sqm. Sales gallery opening: 15 March 2027. Apartment mix: 2 and 3 BHK.';
export const V2 = 'Project: Cedar Heights (fictional). Entrance facade: terracotta. Clubhouse area: 1,350 sqm. Sales gallery opening: 22 March 2027. Apartment mix: 2 and 3 BHK.';

/** Fake AI whose behaviour tests control: a queue of results/errors. */
export function fakeAi(queue) {
  return { model: 'fake', calls: 0, async compare() { this.calls++; const next = queue.shift(); if (next instanceof Error) throw next; return next; } };
}
export const aiResult = (changes) => ({ raw: JSON.stringify({ changes }), usage: { prompt: 10, completion: 5 }, latencyMs: 5 });
export const facadeChange = (over = {}) => ({
  field: 'Entrance facade', old_value: 'limestone', new_value: 'terracotta',
  evidence_old: 'Entrance facade: limestone', evidence_new: 'Entrance facade: terracotta',
  affected_department: 'Marketing', suggested_action: 'Update brochure imagery.', certainty: 'explicit', certainty_note: '', ...over,
});

export async function start(aiQueue = []) {
  const cfg = { ...loadConfig({ JWT_SECRET: 'test-secret' }), seedPassword: PASSWORD };
  const db = openDb(':memory:');
  seed(db, loadOrgConfig(), PASSWORD);
  const ai = fakeAi(aiQueue);
  const server = createApp({ db, cfg: { ...cfg, ai: { ...cfg.ai, maxRunsPerOrgPerDay: 20 } }, ai, rateLimits: false }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function client(email) {
    let cookie = '';
    const call = async (method, path, body, form) => {
      const res = await fetch(base + path, {
        method,
        headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
        body: form ?? (body ? JSON.stringify(body) : undefined),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    };
    if (email) { const r = await call('POST', '/auth/login', { email, password: PASSWORD }); if (r.status !== 200) throw new Error('login failed ' + email); }
    return {
      get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}),
      upload: (p, name, text) => { const f = new FormData(); f.append('file', new Blob([text]), name); return call('POST', p, null, f); },
    };
  }
  return { db, ai, client, close: () => server.close() };
}

export const projectId = (db, orgSlug) => db.prepare('SELECT p.id FROM projects p JOIN organisations o ON o.id=p.org_id WHERE o.slug=?').get(orgSlug).id;
