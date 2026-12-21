import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { issueSession, clearSession, authenticate } from '../auth.js';

const Login = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // equalise timing for unknown emails

export const orgView = (o) => ({ slug: o.slug, name: o.name, primaryColor: o.primary_color, settings: JSON.parse(o.settings) });

export function authRoutes({ db, cfg }) {
  const r = express.Router();

  r.post('/login', (req, res) => {
    const p = Login.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Email and password are required' });
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(p.data.email.toLowerCase());
    const ok = bcrypt.compareSync(p.data.password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ error: 'Invalid email or password' });
    issueSession(res, user, cfg);
    res.json(sessionBody(db, user));
  });

  r.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

  r.get('/me', authenticate(db, cfg), (req, res) => res.json(sessionBody(db, req.user)));
  return r;
}

function sessionBody(db, u) {
  const org = db.prepare('SELECT * FROM organisations WHERE id=?').get(u.org_id);
  return { user: { id: u.id, name: u.name, email: u.email, role: u.role, department: u.department }, organisation: orgView(org) };
}
