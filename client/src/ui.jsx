import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { changeCode, diffWords, fmtDateTime } from './lib.js';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

/* ---------- icons: one 1.6px stroke family ---------- */
const PATHS = {
  queue: 'M4 6h16M4 12h10M4 18h6M17 14l2 2 3-4',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  feed: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20a2 2 0 0 0 4 0',
  upload: 'M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  alert: 'M12 4l9 16H3L12 4ZM12 10v4M12 17.2v.1',
  refresh: 'M20 11a8 8 0 0 0-14.5-3.5L4 9m0-5v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15m0 5v-5h-5',
  eye: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  eyeOff: 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.3 7.6A17 17 0 0 0 2 12s3.6 6 10 6c1.5 0 2.8-.3 4-.8',
  out: 'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  down: 'M6 9l6 6 6-6',
};
export function Icon({ name, size = 18, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/* ---------- certainty: shape + word, never colour alone ---------- */
const CERT = { explicit: 'Explicit change', inferred: 'Inferred impact', uncertain: 'Uncertain' };
export function CertaintyGlyph({ kind, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={`glyph ${kind}`}>
      {kind === 'explicit' && <circle cx="8" cy="8" r="6" fill="currentColor" />}
      {kind === 'inferred' && (<><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" /></>)}
      {kind === 'uncertain' && <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.4 2" />}
    </svg>
  );
}
export const Certainty = ({ kind }) => <span className={`certainty ${kind}`}><CertaintyGlyph kind={kind} />{CERT[kind]}</span>;

export function Stamp({ status }) {
  const icon = { approved: 'check', rejected: 'x', pending: null }[status];
  return <span className={`stamp ${status}`}>{icon && <Icon name={icon} size={12} />}{status}</span>;
}

export const Dept = ({ name }) => <span className="dept">{name}</span>;

/* ---------- diffed quote ---------- */
function Quote({ parts, side }) {
  return <q className="quote">{parts.map((p, i) => (p.c ? <mark key={i} className={side}>{p.t}</mark> : <span key={i}>{p.t}</span>))}</q>;
}

/** Everything a reviewer needs to judge one change: evidence, certainty, routing, action, history. */
export function ChangeEvidence({ c, showEvidence = true }) {
  const [oldParts, newParts] = diffWords(c.evidence_old || '', c.evidence_new || '');
  return (
    <div className="evidence">
      {showEvidence && c.evidence_old && (
        <>
          {!c.evidence_verified && (
            <div className="notice hatched" role="note">
              <Icon name="alert" size={18} />
              <div><strong>Evidence not found in the documents.</strong> The AI’s quotes below do not appear word-for-word in either version. Check the source documents before you decide.</div>
            </div>
          )}
          <div className="quotes">
            <div><h4>Before</h4><Quote parts={oldParts} side="del" /></div>
            <div><h4>After</h4><Quote parts={newParts} side="ins" /></div>
          </div>
        </>
      )}
      <dl className="facts">
        <div><dt>Affects</dt><dd><Dept name={c.department} /></dd></div>
        <div><dt>Certainty</dt><dd><Certainty kind={c.certainty} />{c.certainty_note && <span className="subtle"> — {c.certainty_note}</span>}</dd></div>
        <div className="wide"><dt>Suggested action</dt><dd>{c.suggested_action}</dd></div>
      </dl>
      {c.decisions?.length > 0 && (
        <ol className="history" aria-label="Decision history">
          {c.decisions.map((d) => (
            <li key={d.id}><Stamp status={d.decision} /> <span>{d.reviewer} · {fmtDateTime(d.decided_at)}</span>{d.comment && <p>“{d.comment}”</p>}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** One revision line: code, field, was → now. Used in lists. */
export function Revision({ c, big = false }) {
  return (
    <div className={`revision ${big ? 'big' : ''}`}>
      <span className="code">{changeCode(c.id)}</span>
      <span className="field">{c.field}</span>
      <span className="values"><s>{c.old_value}</s><Icon name="arrow" size={big ? 22 : 14} /><strong>{c.new_value}</strong></span>
    </div>
  );
}

export const Skeleton = ({ rows = 3 }) => (
  <div className="skeleton" aria-hidden="true">{Array.from({ length: rows }, (_, i) => <div key={i} style={{ width: `${92 - i * 11}%` }} />)}</div>
);

export const Empty = ({ title, children, action }) => (
  <div className="empty"><h3>{title}</h3><p>{children}</p>{action}</div>
);

export function Segmented({ label, value, options, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, text, n]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}{n != null && <span className="n">{n}</span>}</button>
      ))}
    </div>
  );
}

/* ---------- toasts: announced politely, auto-dismiss ---------- */
export function useToasts() {
  const [items, setItems] = useState([]);
  const id = useRef(0);
  const push = useCallback((text, { kind = 'ok', detail } = {}) => {
    const n = ++id.current;
    setItems((s) => [...s, { n, text, kind, detail }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.n !== n)), kind === 'error' ? 9000 : 5000);
  }, []);
  const dismiss = (n) => setItems((s) => s.filter((t) => t.n !== n));
  const region = (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.n} className={`toast ${t.kind}`}>
          <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={18} />
          <div><strong>{t.text}</strong>{t.detail && <p>{t.detail}</p>}</div>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.n)}><Icon name="x" size={14} /></button>
        </div>
      ))}
    </div>
  );
  return [push, region];
}

export function useKey(handler, deps) {
  useEffect(() => {
    const on = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
      handler(e);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
