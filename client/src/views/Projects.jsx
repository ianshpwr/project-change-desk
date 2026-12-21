import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { changeCode, fmtDate, fmtDateTime, useLoad } from '../lib.js';
import { Certainty, ChangeEvidence, Dept, Empty, Icon, Revision, Segmented, Skeleton, Stamp, useApp } from '../ui.jsx';

export default function Projects({ route }) {
  const { data, error, loading } = useLoad('/projects');
  const { navigate } = useApp();
  useEffect(() => { if (data?.length === 1 && !route[1]) navigate(`/projects/${data[0].id}`); }, [data, route, navigate]);
  if (route[1]) return <ProjectPage id={Number(route[1])} projects={data} />;
  return (
    <div className="page">
      <header className="page-head"><div><h1>Projects</h1><p className="subtle">Pick a project to upload a revised brief or see its changes.</p></div></header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading && !data && <Skeleton />}
      {data?.length === 0 && <Empty title="No projects yet">Projects are set up per organisation in config/organisations.json.</Empty>}
      <ul className="plain-list">
        {data?.map((p) => <li key={p.id}><a className="row-link" href={`#/projects/${p.id}`}><strong>{p.name}</strong><Icon name="right" /></a></li>)}
      </ul>
    </div>
  );
}

function ProjectPage({ id, projects }) {
  const { user, toast, refreshCounts } = useApp();
  const project = useLoad(`/projects/${id}`);
  const versions = useLoad(`/projects/${id}/versions`);
  const comps = useLoad(`/projects/${id}/comparisons`);
  const changes = useLoad('/changes');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('all');
  const designer = user.role === 'designer';
  const refresh = () => { project.reload(); versions.reload(); comps.reload(); changes.reload(); refreshCounts(); };

  const vs = versions.data || [];
  const cs = comps.data || [];
  const mine = useMemo(() => (changes.data || []).filter((c) => c.project_id === id), [changes.data, id]);
  const latestPair = vs.length >= 2 ? [vs[1], vs[0]] : null; // vs is newest-first
  const latestComp = latestPair && cs.find((c) => c.from_version === latestPair[0].version_number && c.to_version === latestPair[1].version_number);
  const pendingCount = mine.filter((c) => c.status === 'pending').length;

  // Where is this project in Upload → Compare → Review?
  const step = vs.length < 2 ? 1 : !latestComp || latestComp.status !== 'ready' ? 2 : pendingCount > 0 ? 3 : 4;

  const run = async (key, fn, okText, detail) => {
    setBusy(key);
    try { await fn(); toast(okText, { detail }); } catch (e) { toast(e.message, { kind: 'error' }); }
    setBusy(''); refresh();
  };
  const upload = (file) => {
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    run('upload', () => api(`/projects/${id}/versions`, { method: 'POST', form }), `${file.name} uploaded`, 'Saved as a new version. Earlier versions are never overwritten.');
  };
  const compare = () => run('compare', () => api(`/projects/${id}/comparisons`, { method: 'POST', body: {} }), 'Comparison complete', 'Detected changes are waiting for a reviewer.');
  const retry = (cid) => run('compare', () => api(`/projects/${id}/comparisons/${cid}/retry`, { method: 'POST' }), 'Comparison complete', 'Detected changes are waiting for a reviewer.');

  const name = project.data?.name || projects?.find((p) => p.id === id)?.name;
  const shown = mine.filter((c) => filter === 'all' || c.status === filter);
  const count = (s) => mine.filter((c) => c.status === s).length;
  const current = Object.entries(project.data?.currentApprovedValues || {});

  if (project.error) return <div className="page"><Empty title="Project not found" action={<a className="button" href="#/projects">Back to projects</a>}>You may not have access to it, or it no longer exists.</Empty></div>;

  return (
    <div className="page">
      <header className="page-head">
        <div><p className="crumb"><a href="#/projects">Projects</a></p><h1>{name || '…'}</h1></div>
      </header>

      <Steps step={step} />

      <div className="cols">
        <div className="col-main">
          {/* the one thing to do next */}
          {step === 1 && (designer ? <DropZone busy={busy === 'upload'} onFile={upload} first={vs.length === 0} next={vs.length + 1} /> : <p className="notice">Waiting for a designer to upload {vs.length === 0 ? 'the first two versions' : 'a revised version'} of the brief.</p>)}
          {step === 2 && latestComp?.status === 'ai_failed' && (
            <div className="notice failed" role="alert">
              <Icon name="alert" size={20} />
              <div>
                <strong>The AI comparison didn’t finish.</strong>
                <p>{latestComp.error}. Your versions are safe and nothing was lost.</p>
                {designer && <button type="button" className="primary" disabled={busy === 'compare'} onClick={() => retry(latestComp.id)}><Icon name="refresh" size={16} />{busy === 'compare' ? 'Retrying…' : 'Retry comparison'}</button>}
              </div>
            </div>
          )}
          {step === 2 && latestComp?.status !== 'ai_failed' && (
            <div className="next">
              <div><h2>Compare v{latestPair[0].version_number} → v{latestPair[1].version_number}</h2><p className="subtle">AI will list what changed, with quoted evidence from both versions. Nothing becomes current until a reviewer approves it.</p></div>
              {designer ? <button type="button" className="primary" disabled={busy === 'compare'} onClick={compare}><Icon name="spark" size={16} />{busy === 'compare' ? 'Analysing… about 10 seconds' : 'Compare with AI'}</button> : <p className="subtle">A designer needs to run the comparison.</p>}
            </div>
          )}
          {step === 3 && (
            <div className="next">
              <div><h2>{pendingCount} change{pendingCount > 1 ? 's' : ''} waiting for review</h2><p className="subtle">{user.role === 'reviewer' ? 'Decide on each one with the evidence beside it.' : 'A reviewer has been asked to decide. You will see the outcome here.'}</p></div>
              {user.role === 'reviewer' && <a className="button primary" href="#/review">Open review queue</a>}
            </div>
          )}
          {step === 4 && <p className="notice ok"><Icon name="check" size={18} /> All detected changes have been decided.{designer && ' Upload a new revision to start another round.'}</p>}

          <section aria-labelledby="changes-h">
            <div className="section-head">
              <h2 id="changes-h">Changes</h2>
              {mine.length > 0 && <Segmented label="Filter by status" value={filter} onChange={setFilter} options={[['all', 'All', mine.length], ['pending', 'Pending', count('pending')], ['approved', 'Approved', count('approved')], ['rejected', 'Rejected', count('rejected')]]} />}
            </div>
            {changes.loading && !changes.data && <Skeleton />}
            {changes.data && mine.length === 0 && <Empty title="No changes detected yet">Upload two versions of the brief and run the comparison. Each detected change appears here.</Empty>}
            {mine.length > 0 && shown.length === 0 && <p className="subtle">No {filter} changes.</p>}
            <ul className="schedule">
              {shown.map((c) => (
                <li key={c.id}>
                  <details>
                    <summary>
                      <Revision c={c} />
                      <span className="meta">{!c.evidence_verified && <span className="warnflag"><Icon name="alert" size={14} />Evidence unverified</span>}{c.certainty !== 'explicit' && <Certainty kind={c.certainty} />}<Dept name={c.department} /><Stamp status={c.status} /></span>
                      <Icon name="down" size={16} className="chev" />
                    </summary>
                    <ChangeEvidence c={c} />
                  </details>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="col-side">
          <section className="sheet" aria-labelledby="cur-h">
            <h2 id="cur-h">Current approved values</h2>
            {current.length === 0 ? <p className="subtle">Nothing approved yet. Values appear here only after a reviewer approves them.</p> : (
              <table className="spec"><tbody>{current.map(([f, v]) => <tr key={f}><th scope="row">{f}</th><td>{v.value}<small>since {fmtDate(v.since)}</small></td></tr>)}</tbody></table>
            )}
          </section>
          <section className="sheet" aria-labelledby="ver-h">
            <div className="section-head"><h2 id="ver-h">Versions</h2>{designer && vs.length > 0 && step !== 1 && <UploadButton busy={busy === 'upload'} onFile={upload} />}</div>
            {versions.loading && !versions.data && <Skeleton rows={2} />}
            {vs.length === 0 && versions.data && <p className="subtle">No versions yet.</p>}
            <ul className="versions">
              {vs.map((v) => <VersionRow key={v.id} v={v} projectId={id} />)}
            </ul>
            {designer && step === 1 && vs.length > 0 && <p className="subtle fine">Upload one more version to compare.</p>}
            {cs.length > 0 && (<><h3>Comparison history</h3><ul className="versions">{cs.map((c) => (
              <li key={c.id}><span className="code">v{c.from_version} → v{c.to_version}</span><span>{c.status === 'ready' ? `${c.change_count} change${c.change_count === 1 ? '' : 's'}` : c.status === 'ai_failed' ? 'AI failed' : 'Running'}</span><small>{fmtDateTime(c.updated_at)}</small></li>))}</ul></>)}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Steps({ step }) {
  const items = ['Upload revised brief', 'Compare with AI', 'Reviewer decides'];
  return (
    <ol className="steps" aria-label="Progress">
      {items.map((t, i) => {
        const n = i + 1; const state = step > n ? 'done' : step === n ? 'now' : 'todo';
        return <li key={t} className={state} aria-current={state === 'now' ? 'step' : undefined}><span className="dot">{state === 'done' ? <Icon name="check" size={14} /> : n}</span>{t}</li>;
      })}
    </ol>
  );
}

function UploadButton({ onFile, busy }) {
  return <label className={`button small ${busy ? 'is-busy' : ''}`}><Icon name="upload" size={16} />{busy ? 'Uploading…' : 'Upload'}<input type="file" accept=".txt,.pdf" hidden disabled={busy} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} /></label>;
}

function DropZone({ onFile, busy, first, next }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);
  return (
    <div className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files[0]); }}>
      <Icon name="upload" size={28} />
      <div>
        <h2>{first ? 'Upload the first version of the brief' : `Upload version ${next} (the revised brief)`}</h2>
        <p className="subtle">Drop a .txt or text-based .pdf here, up to 1 MB. Each upload becomes a new numbered version; nothing is overwritten.</p>
      </div>
      <button type="button" className="primary" disabled={busy} onClick={() => input.current.click()}>{busy ? 'Uploading…' : 'Choose file'}</button>
      <input ref={input} type="file" accept=".txt,.pdf" hidden onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} />
    </div>
  );
}

function VersionRow({ v, projectId }) {
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState(null);
  const toggle = async () => { if (!open && !doc) setDoc(await api(`/projects/${projectId}/versions/${v.version_number}`).catch(() => ({ content: 'Could not load this version.' }))); setOpen(!open); };
  return (
    <li className="ver">
      <button type="button" className="ver-head" aria-expanded={open} onClick={toggle}>
        <span className="code">v{v.version_number}</span><span className="fname">{v.filename}</span><small>{v.uploaded_by} · {fmtDate(v.uploaded_at)}</small><Icon name="down" size={14} className="chev" />
      </button>
      {open && doc && <pre className="doc">{doc.content}</pre>}
    </li>
  );
}
