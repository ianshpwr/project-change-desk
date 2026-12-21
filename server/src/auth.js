import jwt from 'jsonwebtoken';

const COOKIE = 'pcd_session';

// Single place where role -> capability is defined.
export const CAN = {
  upload: ['designer'],
  compare: ['designer'],
  viewDocuments: ['designer', 'reviewer'],
  viewPending: ['designer', 'reviewer'],
  review: ['reviewer'],
  viewApproved: ['designer', 'reviewer', 'marketing', 'sales'],
};

export function issueSession(res, user, cfg) {
  const token = jwt.sign({ sub: user.id }, cfg.jwtSecret, { expiresIn: '8h' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: cfg.cookieSecure, maxAge: 8 * 3600 * 1000 });
}
export const clearSession = (res) => res.clearCookie(COOKIE);

/** Identity comes from the DB row, never from client-supplied org/role values. */
export function authenticate(db, cfg) {
  return (req, res, next) => {
    const token = req.cookies?.[COOKIE];
    if (!token) return res.status(401).json({ error: 'Not signed in' });
    let payload;
    try { payload = jwt.verify(token, cfg.jwtSecret); } catch { return res.status(401).json({ error: 'Session expired' }); }
    const user = db.prepare('SELECT id, org_id, email, name, role, department FROM users WHERE id=?').get(payload.sub);
    if (!user) return res.status(401).json({ error: 'Unknown user' });
    req.user = user;
    next();
  };
}

export const require_ = (capability) => (req, res, next) =>
  CAN[capability].includes(req.user.role) ? next() : res.status(403).json({ error: 'Your role is not allowed to do this' });
