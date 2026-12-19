import { AuthTop } from '../lib/brand.jsx';
import { logOut } from '../lib/session.jsx';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, loginEmail, tenDigits, friendly, mobileFromEmail } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { STORE_TYPES, STARTER_PRODUCTS, inr } from '../lib/format.js';

// New store sign-up. `finishing` = signed in already but no store yet
// (e.g. the store step failed last time), so only the store form shows.
export default function Register({ finishing }) {
  const s = useSession();
  const nav = useNavigate();
  const [plans, setPlans] = useState([]);
  const [f, setF] = useState({ name: '', owner: '', type: 'Grocery', city: '', phone: '', whatsapp: '', gstin: '', upi: '', plan: 'starter', pw: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Came from another shop's referral link: remember the code until the store is approved
  useState(() => { const r = new URLSearchParams(location.search).get('ref'); if (r && /^TT[0-9A-F]{5}$/i.test(r)) try { localStorage.setItem('tt_ref', r.toUpperCase()); } catch { /* ignore */ } });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => data && setPlans(data));
  }, [s.user]);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    const phone = tenDigits(f.phone || (finishing ? mobileFromEmail(s.user.email) : ''));
    if (phone.length !== 10) { setErr('Enter a 10-digit mobile number.'); return; }
    setBusy(true);
    try {
      if (!finishing) {
        const { data: su, error } = await supabase.auth.signUp({ email: loginEmail(phone), password: f.pw });
        if (error) throw error;
        if (!su.session) throw new Error('Your login was made, but TillTalk is still asking for email confirmation. Please contact TillTalk support.');
      }
      const { error: e2 } = await supabase.rpc('create_store', {
        p_name: f.name, p_owner_name: f.owner, p_type: f.type, p_city: f.city, p_phone: phone,
        p_whatsapp: f.whatsapp, p_gstin: f.gstin.toUpperCase(), p_upi: f.upi, p_plan: f.plan,
        p_products: (STARTER_PRODUCTS[f.type] || []).map(([name, price, gst_rate]) => ({ name, price, gst_rate })),
      });
      if (e2) throw e2;
      await s.refresh();
      toast('Store registered');
      nav('/');
    } catch (er) {
      setErr(friendly(er));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <AuthTop home={!finishing} />
      <div className="hero">
        <h1>{finishing ? 'Your store' : 'New store'}</h1>
        <p className="mut">Each store gets its own login, customers, bills and WhatsApp messages. No other store can see them.</p>
      </div>
      <form className="card" onSubmit={submit}>
        <div className="grid2">
          <label>Store name<input value={f.name} onChange={set('name')} required maxLength={80} /></label>
          <label>Owner name<input value={f.owner} onChange={set('owner')} required /></label>
          <label>Type<select value={f.type} onChange={set('type')}>{STORE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>City<input value={f.city} onChange={set('city')} /></label>
          {!finishing && <label>Mobile (your login)<input value={f.phone} onChange={set('phone')} inputMode="tel" required /></label>}
          <label>WhatsApp number<input value={f.whatsapp} onChange={set('whatsapp')} inputMode="tel" placeholder="Same as mobile" /></label>
          <label>GSTIN (optional)<input value={f.gstin} onChange={set('gstin')} maxLength={15} /></label>
          <label>UPI ID (optional)<input value={f.upi} onChange={set('upi')} placeholder="yourshop@okaxis" /></label>
          <label>Plan
            <select value={f.plan} onChange={set('plan')}>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.price > 0 ? inr(p.price) + '/month' : 'Free'}</option>)}
            </select>
          </label>
          {!finishing && <label>Password<input type="password" value={f.pw} onChange={set('pw')} minLength={6} required autoComplete="new-password" /></label>}
        </div>
        {err && <p className="err">{err}</p>}
        <label className="sw" style={{ alignItems: 'flex-start' }}><input type="checkbox" required /> <span>I agree to the <Link to="/terms" target="_blank">Terms of use</Link> and <Link to="/privacy" target="_blank">Privacy policy</Link>, and I'll message only customers who agree.</span></label>
        <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create store'}</button>
        {finishing
          ? <button type="button" className="btn ghost" onClick={logOut}>Log out</button>
          : <Link className="btn ghost" to="/">I already have a login</Link>}
        <p className="small mut" style={{ margin: 0 }}>TillTalk approves each new store, usually within one working day. You then get 7 days free to try it (the Free plan includes 25 bills and 10 WhatsApp messages), and we'll check the plan with you before any charge.</p>
      </form>
    </div>
  );
}
