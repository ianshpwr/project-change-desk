import { useRef, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../ui.jsx';

const ACCOUNTS = [
  { org: 'Alpha Developments', people: [['designer@alpha.test', 'Designer', 'Uploads briefs, runs AI comparison'], ['reviewer@alpha.test', 'Reviewer', 'Approves or rejects changes'], ['marketing@alpha.test', 'Marketing', 'Sees approved changes & alerts'], ['sales@alpha.test', 'Sales', 'Sees approved changes & alerts']] },
  { org: 'Beta Estates', people: [['designer@beta.test', 'Designer', 'Uploads briefs, runs AI comparison'], ['reviewer@beta.test', 'Reviewer', 'Approves or rejects changes']] },
];

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const pw = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try { onLogin(await api('/auth/login', { method: 'POST', body: { email: email.trim(), password } })); }
    catch (x) { setErr(x.message); setBusy(false); pw.current?.select(); }
  };

  return (
    <div className="login-page">
      <section className="login-intro">
        <p className="product">Project Change Desk</p>
        <h1>Every change to a project brief, checked and signed off.</h1>
        <p>Upload a revised brief, let AI list what changed with the evidence, and approve only what the documents support. Marketing and Sales are alerted once it is approved.</p>
      </section>
      <section className="login-panel">
        <form onSubmit={submit} noValidate>
          <h2>Sign in</h2>
          <label>Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus required />
          </label>
          <label>Password
            <span className="pw">
              <input ref={pw} type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}><Icon name={show ? 'eyeOff' : 'eye'} /></button>
            </span>
          </label>
          {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
          <button className="primary" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <div className="accounts">
          <h3>Demo accounts</h3>
          <p className="subtle">Choose one to fill the email, then enter the demo password.</p>
          {ACCOUNTS.map((g) => (
            <div key={g.org} className="account-group">
              <h4>{g.org}</h4>
              {g.people.map(([mail, role, what]) => (
                <button key={mail} type="button" className="account" aria-pressed={email === mail} onClick={() => { setEmail(mail); pw.current?.focus(); }}>
                  <strong>{role}</strong><span>{what}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
