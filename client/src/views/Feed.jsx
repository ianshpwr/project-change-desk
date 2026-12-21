import { useMemo, useState } from 'react';
import { changeCode, fmtDateTime, useLoad } from '../lib.js';
import { ChangeEvidence, Dept, Empty, Icon, Revision, Skeleton, Stamp, useApp } from '../ui.jsx';

export default function Feed() {
  const { user } = useApp();
  const { data, error, loading } = useLoad('/feed');
  const [dept, setDept] = useState(['marketing', 'sales'].includes(user.role) ? user.department : 'all');
  const depts = useMemo(() => [...new Set((data || []).map((c) => c.department))].sort(), [data]);
  const groups = useMemo(() => {
    const m = new Map();
    for (const c of data || []) if (dept === 'all' || c.department === dept) m.set(c.project_name, [...(m.get(c.project_name) || []), c]);
    return [...m];
  }, [data, dept]);

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Approved changes</h1><p className="subtle">Only changes a reviewer has approved. Newest first.</p></div>
        {data?.length > 0 && (
          <label className="inline-field">Department
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="all">All departments</option>
              {depts.map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
        )}
      </header>
      {error && <p className="form-error" role="alert"><Icon name="alert" size={16} />{error}</p>}
      {loading && !data && <Skeleton rows={4} />}
      {data?.length === 0 && <Empty title="No approved changes yet">When a reviewer approves a change it appears here, and the affected department is alerted.</Empty>}
      {data?.length > 0 && groups.length === 0 && <p className="subtle">No approved changes affect {dept}. <button className="link" onClick={() => setDept('all')}>Show all departments</button></p>}
      {groups.map(([project, items]) => (
        <section key={project} className="feed-group" aria-labelledby={`g-${project}`}>
          <h2 id={`g-${project}`}>{project}</h2>
          <ul className="schedule">
            {items.map((c) => {
              const last = c.decisions[c.decisions.length - 1];
              return (
                <li key={c.id}>
                  <details>
                    <summary>
                      <Revision c={c} />
                      <span className="meta"><Dept name={c.department} /><Stamp status="approved" /></span>
                      <Icon name="down" size={16} className="chev" />
                    </summary>
                    <div className="feed-body">
                      <p className="approved-by">{last && <>Approved by {last.reviewer} · {fmtDateTime(last.decided_at)}</>}</p>
                      <ChangeEvidence c={c} showEvidence={!!c.evidence_old} />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
