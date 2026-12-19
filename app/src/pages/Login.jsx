import { Logo, AppIcon, PoweredBy } from '../lib/brand.jsx';
import { ThemeButton } from '../lib/lookui.jsx';
import { t as tr, LANGS, getLang, setLang } from '../lib/i18n.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, loginEmail, tenDigits, friendly } from '../lib/supabase.js';

export default function Login() {
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    const raw = phone.trim();
    // Admins sign in with their email; stores and staff with their mobile.
    const email = raw.includes('@') ? raw : loginEmail(raw);
    if (!raw.includes('@') && tenDigits(raw).length !== 10) { setErr('Enter your 10-digit mobile number.'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (error) setErr(friendly(error));
  }

  return (
    <div className="auth">
      <div className="hero">
        <div className="row" style={{ alignItems: 'center' }}><h1 style={{ flex: 1 }}><Logo h={46} /></h1><ThemeButton /></div>
        <p className="mut">Billing for any kind of shop. Bills, reminders and offers go to customers on WhatsApp.</p>
      </div>
      <form className="card" onSubmit={submit}>
        <h2>{tr('Log in')}</h2>
        <label>{tr('Mobile number')}
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="username" required />
        </label>
        <label>{tr('Password')}
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
        </label>
        {err && <p className="err">{err}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <Link className="btn ghost" to="/register">{tr('Register a new store')}</Link>
        <select value={getLang()} onChange={(e) => setLang(e.target.value)} aria-label="Language">{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <p className="small mut" style={{ margin: 0 }}>Staff log in with their own mobile number. Forgot your password? Store owners: contact TillTalk support. Staff: ask your store owner to reset it.</p>
        <p className="small mut" style={{ margin: 0 }}><Link to="/help">Help</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/terms">Terms</Link></p>
      </form>
    </div>
  );
}
