import { parseAiOutput, verifyChanges, AiError } from './ai.js';
import { tx } from './db.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * Run (or re-run) the AI comparison for a comparison row.
 * The row is claimed atomically so two requests can't analyse the same comparison at once.
 * Any AI failure leaves the comparison in 'ai_failed' with documents intact, ready for retry.
 */
export async function runComparison({ db, cfg, ai }, comparisonId, orgId) {
  const claimed = db.prepare(`UPDATE comparisons SET status='analysing', error=NULL, attempts=attempts+1, updated_at=datetime('now')
    WHERE id=? AND org_id=? AND (status='ai_failed' OR (status='analysing' AND attempts=0) OR (status='analysing' AND updated_at < datetime('now','-5 minutes')))`)
    .run(comparisonId, orgId);
  if (!claimed.changes) throw new HttpError(409, 'This comparison is already running or finished');

  const cmp = db.prepare('SELECT * FROM comparisons WHERE id=? AND org_id=?').get(comparisonId, orgId);
  const oldDoc = db.prepare('SELECT content FROM document_versions WHERE id=? AND org_id=?').get(cmp.from_version_id, orgId);
  const newDoc = db.prepare('SELECT content FROM document_versions WHERE id=? AND org_id=?').get(cmp.to_version_id, orgId);

  const fail = (code, message, extra = {}) => {
    db.prepare(`INSERT INTO ai_calls (org_id, comparison_id, ok, error, latency_ms, prompt_tokens, completion_tokens) VALUES (?,?,0,?,?,?,?)`)
      .run(orgId, comparisonId, `${code}: ${message}`, extra.latencyMs ?? null, extra.prompt ?? null, extra.completion ?? null);
    db.prepare(`UPDATE comparisons SET status='ai_failed', error=?, updated_at=datetime('now') WHERE id=?`).run(message, comparisonId);
  };

  // Cost guard: cap AI calls per organisation per day.
  const { n } = db.prepare(`SELECT COUNT(*) n FROM ai_calls WHERE org_id=? AND created_at >= datetime('now','start of day')`).get(orgId);
  if (n >= cfg.ai.maxRunsPerOrgPerDay) {
    db.prepare(`UPDATE comparisons SET status='ai_failed', error=?, updated_at=datetime('now') WHERE id=?`)
      .run('Daily AI usage limit reached for your organisation. Try again tomorrow.', comparisonId);
    return db.prepare('SELECT * FROM comparisons WHERE id=?').get(comparisonId);
  }

  let result, changes;
  try {
    result = await ai.compare(oldDoc.content, newDoc.content);
    changes = verifyChanges(parseAiOutput(result.raw), oldDoc.content, newDoc.content);
  } catch (e) {
    const known = e instanceof AiError;
    if (!known) console.error('Unexpected AI pipeline error:', e);
    fail(known ? e.code : 'unexpected', known ? e.message : 'Unexpected error while analysing', { latencyMs: result?.latencyMs });
    return db.prepare('SELECT * FROM comparisons WHERE id=?').get(comparisonId);
  }

  tx(db, () => {
    const ins = db.prepare(`INSERT INTO changes (org_id, project_id, comparison_id, field, old_value, new_value, evidence_old, evidence_new,
      evidence_verified, department, suggested_action, certainty, certainty_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const c of changes) {
      ins.run(orgId, cmp.project_id, comparisonId, c.field, c.old_value, c.new_value, c.evidence_old, c.evidence_new,
        c.evidence_verified, c.department, c.suggested_action, c.certainty, c.certainty_note);
    }
    db.prepare(`INSERT INTO ai_calls (org_id, comparison_id, ok, latency_ms, prompt_tokens, completion_tokens) VALUES (?,?,1,?,?,?)`)
      .run(orgId, comparisonId, result.latencyMs, result.usage.prompt, result.usage.completion);
    db.prepare(`UPDATE comparisons SET status='ready', model=?, error=NULL, updated_at=datetime('now') WHERE id=?`).run(ai.model, comparisonId);
  });
  return db.prepare('SELECT * FROM comparisons WHERE id=?').get(comparisonId);
}
