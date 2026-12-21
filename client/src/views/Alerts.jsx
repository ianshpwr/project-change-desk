import { useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime, useLoad } from '../lib.js';
import { Dept, Empty, Icon, Skeleton, useApp } from '../ui.jsx';

function split(message) {
  const i = message.indexOf('. Action: ');
  return i < 0 ? [message, ''] : [message.slice(0, i + 1), message.slice(i + 10)];
}

export default function Alerts() {
  const { user, refreshCounts } = useApp();
  const { data, error, loading, reload } = useLoad('/alerts');
  const [busy, setBusy] = useState(false);
  const unread = (data || []).filter((a) => !a.read);
  const mark = async (list) => { setBusy(true); await Promise.all(list.map((a) => api(`/alerts/${a.id}/read`, { method: 'POST' }).catch(() => {}))); await reload(); refreshCounts(); setBusy(false); };

  return (
    <div className="page narrow">
      <header className="page-head">
        <div><h1>Alerts</h1><p className="subtle">Approved changes that affect the {user.department} department.</p></div>
        {unread.length > 1 && <button type="button" className="button" disabled={busy} onClick={() => mark(unread)}>Mark all {unread.length} as read</button>}
      </header>
      {error && <p className="form-error" role="alert"><Icon name="alert" size={16} />{error}</p>}
      {loading && !data && <Skeleton rows={3} />}
      {data?.length === 0 && <Empty title="No alerts for your department">When a reviewer approves a change that affects {user.department}, you’ll be told here with what to do about it.</Empty>}
      <ul className="alerts">
        {data?.map((a) => {
          const [what, action] = split(a.message);
          return (
            <li key={a.id} className={a.read ? 'read' : 'unread'}>
              <span className="pip" aria-label={a.read ? 'Read' : 'Unread'} />
              <div>
                <p className="what">{what}</p>
                {action && <p className="todo"><strong>To do:</strong> {action}</p>}
                <p className="when"><Dept name={a.department} /> {fmtDateTime(a.created_at)}</p>
              </div>
              {!a.read && <button type="button" className="button small" disabled={busy} onClick={() => mark([a])}>Mark read</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
