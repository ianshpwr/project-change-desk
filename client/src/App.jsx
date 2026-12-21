import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { brandVars, useRoute } from './lib.js';
import { AppContext, Icon, useToasts } from './ui.jsx';
import Login from './views/Login.jsx';
import Projects from './views/Projects.jsx';
import Review from './views/Review.jsx';
import Feed from './views/Feed.jsx';
import Alerts from './views/Alerts.jsx';

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = checking, null = signed out
  useEffect(() => { api('/auth/me').then(setSession).catch(() => setSession(null)); }, []);
  if (session === undefined) return <div className="boot" role="status">Loading…</div>;
  if (!session) return <Login onLogin={(s) => { location.hash = ''; setSession(s); }} />;
  return <Shell session={session} onLogout={async () => { await api('/auth/logout', { method: 'POST' }); setSession(null); }} />;
}

function Shell({ session, onLogout }) {
  const { user, organisation: org } = session;
  const canWork = ['designer', 'reviewer'].includes(user.role);
  const [route, navigate] = useRoute();
  const [toast, toastRegion] = useToasts();
  const [counts, setCounts] = useState({ pending: 0, alerts: 0 });

  const refreshCounts = useCallback(async () => {
    const [p, a] = await Promise.all([
      canWork ? api('/changes?status=pending').catch(() => []) : [],
      api('/alerts').catch(() => []),
    ]);
    setCounts({ pending: p.length, alerts: a.filter((x) => !x.read).length });
  }, [canWork]);
  useEffect(() => {
    refreshCounts();
    window.addEventListener('focus', refreshCounts);
    return () => window.removeEventListener('focus', refreshCounts);
  }, [refreshCounts]);

  const nav = useMemo(() => [
    ...(user.role === 'reviewer' ? [['review', 'Review', 'queue', counts.pending]] : []),
    ...(canWork ? [['projects', 'Projects', 'folder']] : []),
    ['feed', 'Approved', 'feed'],
    ['alerts', 'Alerts', 'bell', counts.alerts],
  ], [user.role, canWork, counts]);

  const page = route[0] || nav[0][0];
  const ctx = { session, user, org, counts, refreshCounts, toast, navigate };

  useEffect(() => { document.title = `${nav.find((n) => n[0] === page)?.[1] ?? 'Project Change Desk'} · ${org.name}`; }, [page, nav, org.name]);

  return (
    <AppContext.Provider value={ctx}>
      <div className="app" style={brandVars(org.primaryColor)}>
        <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main').focus(); }}>Skip to content</a>
        <aside className="rail">
          <div className="titleblock">
            <span className="mark" aria-hidden="true">{org.name.slice(0, 1)}</span>
            <div><strong>{org.name}</strong><span>Project Change Desk</span></div>
          </div>
          <nav aria-label="Main">
            {nav.map(([key, label, icon, n]) => (
              <a key={key} href={`#/${key}`} aria-current={page === key ? 'page' : undefined} className={page === key ? 'active' : ''}>
                <Icon name={icon} />
                <span>{label}</span>
                {n > 0 && <b className="count" aria-label={`${n} ${key === 'alerts' ? 'unread' : 'waiting'}`}>{n}</b>}
              </a>
            ))}
          </nav>
          <div className="who">
            <div><strong>{user.name}</strong><span>{user.role} · {user.department}</span></div>
            <button type="button" className="icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out"><Icon name="out" /></button>
          </div>
        </aside>
        <main id="main" tabIndex={-1}>
          {page === 'review' && user.role === 'reviewer' && <Review route={route} />}
          {page === 'projects' && canWork && <Projects route={route} />}
          {page === 'feed' && <Feed />}
          {page === 'alerts' && <Alerts />}
          {!['review', 'projects', 'feed', 'alerts'].includes(page) && <p className="empty-page">That page doesn’t exist. Use the menu to continue.</p>}
        </main>
        {toastRegion}
      </div>
    </AppContext.Provider>
  );
}
