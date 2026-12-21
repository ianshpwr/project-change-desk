import express from 'express';
import { z } from 'zod';
import { require_ } from '../auth.js';
import { tx } from '../db.js';
import { HttpError } from '../analysis.js';

const id = (v) => (/^\d+$/.test(String(v)) ? Number(v) : -1);
const Decision = z.object({ decision: z.enum(['approved', 'rejected']), comment: z.string().max(1000).optional().default('') });

const CHANGE_SELECT = `SELECT ch.*, p.name AS project_name FROM changes ch JOIN projects p ON p.id=ch.project_id`;

export function changeRoutes({ db }) {
  const r = express.Router();

  const withHistory = (orgId, rows) => rows.map((c) => ({
    ...c,
    decisions: db.prepare(`SELECT d.id, d.decision, d.comment, d.decided_at, u.name AS reviewer FROM decisions d JOIN users u ON u.id=d.reviewer_id
      WHERE d.org_id=? AND d.change_id=? ORDER BY d.id`).all(orgId, c.id),
  }));

  // Pending / rejected / all — hidden from marketing & sales.
  r.get('/changes', require_('viewPending'), (req, res) => {
    const status = req.query.status;
    if (status && !['pending', 'approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status filter' });
    const rows = db.prepare(`${CHANGE_SELECT} WHERE ch.org_id=? ${status ? 'AND ch.status=?' : ''} ORDER BY ch.id DESC`)
      .all(...[req.user.org_id, status].filter(Boolean));
    res.json(withHistory(req.user.org_id, rows));
  });

  // Approved-change feed — only approved rows ever leave this endpoint.
  r.get('/feed', require_('viewApproved'), (req, res) => {
    const rows = db.prepare(`${CHANGE_SELECT} WHERE ch.org_id=? AND ch.status='approved' ORDER BY ch.decided_at DESC, ch.id DESC`).all(req.user.org_id);
    res.json(withHistory(req.user.org_id, rows).map(({ evidence_old, evidence_new, ...c }) => (
      ['designer', 'reviewer'].includes(req.user.role) ? { ...c, evidence_old, evidence_new } : c)));
  });

  r.post('/changes/:id/decision', require_('review'), (req, res) => {
    const p = Decision.safeParse(req.body ?? {});
    if (!p.success) return res.status(400).json({ error: 'decision must be "approved" or "rejected"' });
    const org = db.prepare('SELECT settings FROM organisations WHERE id=?').get(req.user.org_id);
    const settings = JSON.parse(org.settings);
    const comment = p.data.comment.trim();
    if (p.data.decision === 'approved' && settings.requireCommentOnApprove && !comment) return res.status(400).json({ error: 'A comment is required to approve' });
    if (p.data.decision === 'rejected' && settings.requireCommentOnReject && !comment) return res.status(400).json({ error: 'A comment is required to reject' });

    try {
      const out = tx(db, () => {
        // Org-scoped + status-guarded in one atomic UPDATE: a foreign or already-decided change cannot be touched.
        const upd = db.prepare(`UPDATE changes SET status=?, decided_at=datetime('now') WHERE id=? AND org_id=? AND status='pending'`)
          .run(p.data.decision, id(req.params.id), req.user.org_id);
        if (!upd.changes) {
          const exists = db.prepare('SELECT status FROM changes WHERE id=? AND org_id=?').get(id(req.params.id), req.user.org_id);
          throw new HttpError(exists ? 409 : 404, exists ? `This change was already ${exists.status}` : 'Change not found');
        }
        const ch = db.prepare(`${CHANGE_SELECT} WHERE ch.id=? AND ch.org_id=?`).get(id(req.params.id), req.user.org_id);
        db.prepare('INSERT INTO decisions (org_id, change_id, reviewer_id, decision, comment) VALUES (?,?,?,?,?)')
          .run(req.user.org_id, ch.id, req.user.id, p.data.decision, comment);
        if (p.data.decision === 'approved') {
          const msg = `${ch.project_name}: ${ch.field} changed from "${ch.old_value}" to "${ch.new_value}". Action: ${ch.suggested_action}`;
          db.prepare('INSERT INTO alerts (org_id, change_id, department, message) VALUES (?,?,?,?)').run(req.user.org_id, ch.id, ch.department, msg);
        }
        return ch;
      });
      res.json(withHistory(req.user.org_id, [out])[0]);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
      throw e;
    }
  });

  // Alerts for the caller's own department.
  r.get('/alerts', (req, res) => {
    res.json(db.prepare(`SELECT a.id, a.change_id, a.department, a.message, a.created_at, (ar.user_id IS NOT NULL) AS read
      FROM alerts a LEFT JOIN alert_reads ar ON ar.alert_id=a.id AND ar.user_id=?
      WHERE a.org_id=? AND a.department=? ORDER BY a.id DESC`).all(req.user.id, req.user.org_id, req.user.department)
      .map((a) => ({ ...a, read: !!a.read })));
  });

  r.post('/alerts/:id/read', (req, res) => {
    const a = db.prepare('SELECT id FROM alerts WHERE id=? AND org_id=? AND department=?').get(id(req.params.id), req.user.org_id, req.user.department);
    if (!a) return res.status(404).json({ error: 'Alert not found' });
    db.prepare('INSERT OR IGNORE INTO alert_reads (alert_id, user_id) VALUES (?,?)').run(a.id, req.user.id);
    res.json({ ok: true });
  });

  return r;
}
