import express from 'express';
import multer from 'multer';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { require_ } from '../auth.js';
import { tx } from '../db.js';
import { extractText, MAX_FILE_BYTES, ValidationError } from '../documents.js';
import { runComparison, HttpError } from '../analysis.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch((e) => {
  if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
  if (e instanceof ValidationError) return res.status(400).json({ error: e.message });
  next(e);
});
const id = (v) => (/^\d+$/.test(String(v)) ? Number(v) : -1);

export function projectRoutes(ctx) {
  const { db } = ctx;
  const r = express.Router();

  // Org isolation: the org id always comes from the session; a foreign project is indistinguishable from a missing one (404).
  const loadProject = (req, res, next) => {
    const p = db.prepare('SELECT * FROM projects WHERE id=? AND org_id=?').get(id(req.params.projectId), req.user.org_id);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    req.project = p;
    next();
  };

  r.get('/', (req, res) => {
    res.json(db.prepare('SELECT id, name, created_at FROM projects WHERE org_id=? ORDER BY name').all(req.user.org_id));
  });

  r.get('/:projectId', loadProject, (req, res) => {
    const approved = db.prepare(`SELECT id, field, new_value, department, decided_at FROM changes
      WHERE org_id=? AND project_id=? AND status='approved' ORDER BY decided_at, id`).all(req.user.org_id, req.project.id);
    const current = {}; // latest approved value per field wins
    for (const c of approved) current[c.field] = { value: c.new_value, since: c.decided_at, changeId: c.id };
    res.json({ ...req.project, currentApprovedValues: current });
  });

  r.get('/:projectId/versions', loadProject, require_('viewDocuments'), (req, res) => {
    res.json(db.prepare(`SELECT v.id, v.version_number, v.filename, v.uploaded_at, u.name AS uploaded_by, length(v.content) AS chars
      FROM document_versions v JOIN users u ON u.id=v.uploaded_by WHERE v.org_id=? AND v.project_id=? ORDER BY v.version_number DESC`)
      .all(req.user.org_id, req.project.id));
  });

  r.get('/:projectId/versions/:n', loadProject, require_('viewDocuments'), (req, res) => {
    const v = db.prepare(`SELECT v.id, v.version_number, v.filename, v.content, v.uploaded_at, u.name AS uploaded_by
      FROM document_versions v JOIN users u ON u.id=v.uploaded_by WHERE v.org_id=? AND v.project_id=? AND v.version_number=?`)
      .get(req.user.org_id, req.project.id, id(req.params.n));
    if (!v) return res.status(404).json({ error: 'Version not found' });
    res.json(v);
  });

  r.post('/:projectId/versions', loadProject, require_('upload'), upload.single('file'), wrap(async (req, res) => {
    const content = await extractText(req.file);
    const sha = createHash('sha256').update(content).digest('hex');
    const v = tx(db, () => {
      const last = db.prepare('SELECT version_number, content_sha256 FROM document_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1').get(req.project.id);
      if (last?.content_sha256 === sha) throw new HttpError(409, `Identical to version ${last.version_number}; nothing new to upload`);
      const n = (last?.version_number ?? 0) + 1;
      db.prepare(`INSERT INTO document_versions (org_id, project_id, version_number, filename, content, content_sha256, uploaded_by) VALUES (?,?,?,?,?,?,?)`)
        .run(req.user.org_id, req.project.id, n, req.file.originalname.slice(0, 200), content, sha, req.user.id);
      return db.prepare('SELECT id, version_number, filename, uploaded_at FROM document_versions WHERE project_id=? AND version_number=?').get(req.project.id, n);
    });
    res.status(201).json(v);
  }));

  r.get('/:projectId/comparisons', loadProject, require_('viewPending'), (req, res) => {
    res.json(db.prepare(`SELECT c.id, c.status, c.error, c.model, c.attempts, c.created_at, c.updated_at,
        fv.version_number AS from_version, tv.version_number AS to_version,
        (SELECT COUNT(*) FROM changes ch WHERE ch.comparison_id=c.id) AS change_count
      FROM comparisons c JOIN document_versions fv ON fv.id=c.from_version_id JOIN document_versions tv ON tv.id=c.to_version_id
      WHERE c.org_id=? AND c.project_id=? ORDER BY c.id DESC`).all(req.user.org_id, req.project.id));
  });

  const Compare = z.object({ fromVersion: z.number().int().positive().optional(), toVersion: z.number().int().positive().optional() });
  r.post('/:projectId/comparisons', loadProject, require_('compare'), wrap(async (req, res) => {
    const p = Compare.safeParse(req.body ?? {});
    if (!p.success) throw new HttpError(400, 'fromVersion/toVersion must be positive integers');
    const versions = db.prepare('SELECT id, version_number FROM document_versions WHERE org_id=? AND project_id=? ORDER BY version_number DESC').all(req.user.org_id, req.project.id);
    if (versions.length < 2) throw new HttpError(400, 'Upload at least two versions before comparing');
    const to = p.data.toVersion ? versions.find((v) => v.version_number === p.data.toVersion) : versions[0];
    const from = p.data.fromVersion ? versions.find((v) => v.version_number === p.data.fromVersion) : versions[1];
    if (!from || !to) throw new HttpError(404, 'Version not found');
    if (from.version_number >= to.version_number) throw new HttpError(400, 'fromVersion must be older than toVersion');

    const existing = db.prepare('SELECT id, status FROM comparisons WHERE from_version_id=? AND to_version_id=?').get(from.id, to.id);
    if (existing) return res.status(409).json({ error: `Already compared (status: ${existing.status}). Use retry if it failed.`, comparisonId: existing.id });
    const { lastInsertRowid } = db.prepare(`INSERT INTO comparisons (org_id, project_id, from_version_id, to_version_id, status, requested_by) VALUES (?,?,?,?, 'analysing', ?)`)
      .run(req.user.org_id, req.project.id, from.id, to.id, req.user.id);
    const cmp = await runComparison(ctx, Number(lastInsertRowid), req.user.org_id);
    res.status(cmp.status === 'ready' ? 201 : 502).json(cmp);
  }));

  r.post('/:projectId/comparisons/:id/retry', loadProject, require_('compare'), wrap(async (req, res) => {
    const c = db.prepare('SELECT id FROM comparisons WHERE id=? AND org_id=? AND project_id=?').get(id(req.params.id), req.user.org_id, req.project.id);
    if (!c) throw new HttpError(404, 'Comparison not found');
    const cmp = await runComparison(ctx, c.id, req.user.org_id);
    res.status(cmp.status === 'ready' ? 200 : 502).json(cmp);
  }));

  return r;
}
