import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { changeCode, useLoad } from '../lib.js';
import { CertaintyGlyph, ChangeEvidence, Dept, Empty, Icon, Revision, Skeleton, useApp, useKey } from '../ui.jsx';

export default function Review({ route }) {
  const { org, toast, refreshCounts, navigate } = useApp();
  const { data, error, loading, reload } = useLoad('/changes?status=pending');
  const queue = useMemo(() => (data ? [...data].reverse() : []), [data]); // oldest first = fair queue
  const selectedId = Number(route[1]) || queue[0]?.id;
  const index = Math.max(0, queue.findIndex((c) => c.id === selectedId));
  const current = queue[index];

  const select = (c) => c && navigate(`/review/${c.id}`);
  useKey((e) => {
    if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); select(queue[Math.min(index + 1, queue.length - 1)]); }
    if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); select(queue[Math.max(index - 1, 0)]); }
    if (e.key === 'c') { e.preventDefault(); document.getElementById('decision-comment')?.focus(); }
  }, [queue, index]);

  const afterDecision = async (decided, verb) => {
    const next = queue[index + 1] || queue[index - 1];
    toast(`${changeCode(decided.id)} ${verb}`, { detail: verb === 'approved' ? `${decided.department} has been alerted.` : 'Recorded in the decision history. No alert was sent.' });
    await reload(); refreshCounts();
    if (next) select(next); else navigate('/review');
  };

  return (
    <div className="page review">
      <header className="page-head">
        <div><h1>Review</h1><p className="subtle">{queue.length ? `${queue.length} change${queue.length > 1 ? 's' : ''} waiting for your decision` : 'Changes the AI found in revised briefs'}</p></div>
      </header>
      {error && <p className="form-error" role="alert"><Icon name="alert" size={16} />{error} <button className="link" onClick={reload}>Try again</button></p>}
      {loading && !data && <Skeleton rows={4} />}
      {data && queue.length === 0 && (
        <Empty title="Nothing waiting for review" action={<a className="button" href="#/feed">See approved changes</a>}>
          When a designer compares two versions of a brief, the detected changes appear here for you to approve or reject.
        </Empty>
      )}
      {current && (
        <div className="split">
          <div className="queue-mobile" aria-label="Queue position">
            <button type="button" className="icon-btn" aria-label="Previous change" disabled={index === 0} onClick={() => select(queue[index - 1])}><Icon name="left" /></button>
            <span>Change {index + 1} of {queue.length}</span>
            <button type="button" className="icon-btn" aria-label="Next change" disabled={index === queue.length - 1} onClick={() => select(queue[index + 1])}><Icon name="right" /></button>
          </div>
          <nav className="queue" aria-label="Pending changes">
            <ul>
              {queue.map((c, i) => (
                <li key={c.id}>
                  <button type="button" aria-current={c.id === current.id ? 'true' : undefined} onClick={() => select(c)}>
                    <span className="q-top"><span className="code">{changeCode(c.id)}</span><Dept name={c.department} /></span>
                    <span className="q-field">{c.field}</span>
                    <span className="q-vals"><s>{c.old_value}</s> → {c.new_value}</span>
                    <span className="q-flags">
                      <CertaintyGlyph kind={c.certainty} />
                      <small className={c.certainty !== 'explicit' ? 'warn' : ''}>{c.certainty}</small>
                      {!c.evidence_verified && <small className="bad">evidence unverified</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="keys">Keys: <kbd>J</kbd> <kbd>K</kbd> move · <kbd>C</kbd> comment</p>
          </nav>
          <Detail key={current.id} c={current} org={org} onDecided={afterDecision} onStale={() => { reload(); refreshCounts(); }} />
        </div>
      )}
    </div>
  );
}

function Detail({ c, org, onDecided, onStale }) {
  const { toast } = useApp();
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const box = useRef(null);
  const needs = { approved: org.settings.requireCommentOnApprove, rejected: org.settings.requireCommentOnReject };
  const hint = needs.approved && needs.rejected ? 'Required to approve or reject' : needs.rejected ? 'Required to reject, optional to approve' : needs.approved ? 'Required to approve, optional to reject' : 'Optional';

  useEffect(() => { document.getElementById('detail-title')?.focus({ preventScroll: true }); }, []);

  const decide = async (decision) => {
    const text = comment.trim();
    if (needs[decision] && !text) {
      setProblem(decision === 'rejected' ? 'Add a reason before rejecting, so the designer knows what to fix.' : 'Add a comment before approving.');
      box.current?.focus();
      return;
    }
    setProblem(''); setBusy(decision);
    try {
      const done = await api(`/changes/${c.id}/decision`, { method: 'POST', body: { decision, comment: text } });
      await onDecided(done, decision);
    } catch (e) {
      toast(e.message, { kind: 'error', detail: e.status === 409 ? 'Someone has already decided this change. The queue has been refreshed.' : undefined });
      if (e.status === 409) onStale();
    } finally { setBusy(''); }
  };

  return (
    <article className="sheet detail" aria-labelledby="detail-title">
      <p className="sheet-meta"><span className="code">{changeCode(c.id)}</span> · {c.project_name}</p>
      <h2 id="detail-title" tabIndex={-1}>{c.field}</h2>
      <Revision c={c} big />
      <ChangeEvidence c={c} />
      <section className="decision" aria-label="Your decision">
        <label htmlFor="decision-comment">Comment <span className="req">{hint}</span></label>
        <textarea id="decision-comment" ref={box} value={comment} rows={3} aria-invalid={!!problem} aria-describedby={problem ? 'decision-problem' : undefined}
          onChange={(e) => { setComment(e.target.value); setProblem(''); }} placeholder="Why are you approving or rejecting this?" />
        {problem && <p id="decision-problem" className="form-error" role="alert"><Icon name="alert" size={16} />{problem}</p>}
        <div className="decision-bar">
          <p className="final"><Icon name="lock" size={16} /> Decisions are final and recorded with your name.</p>
          <div className="buttons">
            <button type="button" className="danger" disabled={!!busy} onClick={() => decide('rejected')}>{busy === 'rejected' ? 'Rejecting…' : 'Reject'}</button>
            <button type="button" className="primary" disabled={!!busy} onClick={() => decide('approved')}>{busy === 'approved' ? 'Approving…' : <>Approve <span className="sub">· alerts {c.department}</span></>}</button>
          </div>
        </div>
      </section>
    </article>
  );
}
