import { Link } from 'react-router-dom';
import { logOut } from '../lib/session.jsx';
import Products from './Products.jsx';
import { PackSettings } from './Packs.jsx';
import { LANGS, getLang, setLang } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, STORE_TYPES, GST_RATES } from '../lib/format.js';
import Staff from './Staff.jsx';
import { BillSettings, Controls, PublicPages, ReferShop, Packages, PayPlan, CounterQr } from './SettingsMore.jsx';
import { AddonsCard } from '../lib/addons.jsx';

export default function Settings() {
  const s = useSession();
  const { store } = s;
  return (
    <>
      <h2>Settings</h2>
      <Account />
      <Language store={store} canStore={s.can('settings')} onSaved={s.refresh} />
      {s.can('plan') && <Plan />}
      {s.can('settings') && <AddonsCard />}
      {s.can('staff') && <Staff />}
      {s.can('settings') && <Profile store={store} owner={s.role === 'owner'} onSaved={s.refresh} />}
      {s.can('settings') && <PackSettings store={store} onSaved={s.refresh} />}
      {s.role === 'owner' && <Loyalty store={store} onSaved={s.refresh} />}
      {s.role === 'owner' && <Controls store={store} onSaved={s.refresh} />}
      {s.can('settings') && <BillSettings store={store} onSaved={s.refresh} />}
      {s.can('settings') && <Products storeId={store.id} />}
      {s.can('settings') && <Packages store={store} />}
      {s.can('settings') && <CounterQr store={store} />}
      {s.can('settings') && <PublicPages store={store} onSaved={s.refresh} />}
      {s.role === 'owner' && <ReferShop store={store} />}
      <p className="small mut" style={{ margin: 0 }}><Link to="/help">Help and how-to guides</Link> · <Link to="/setup-sheet">Shop setup sheet</Link> · <a href="/privacy" target="_blank" rel="noopener">Privacy</a> · <a href="/terms" target="_blank" rel="noopener">Terms</a></p>
      <button className="btn ghost" onClick={logOut}>Log out</button>
    </>
  );
}

function Account() {
  const { me, role } = useSession();
  const [pw, setPw] = useState({ a: '', b: '' });
  async function change(e) {
    e.preventDefault();
    if (pw.a !== pw.b) { toast('The two passwords don\'t match'); return; }
    const { error } = await supabase.auth.updateUser({ password: pw.a });
    if (error) toast(friendly(error)); else { toast('Password changed'); setPw({ a: '', b: '' }); }
  }
  return (
    <form className="card" onSubmit={change}>
      <h3>My account</h3>
      <p className="mut" style={{ margin: 0 }}>{me?.name || 'You'} · {role === 'owner' ? 'Owner' : role === 'manager' ? 'Manager' : 'Cashier'}</p>
      <div className="grid2">
        <label>New password<input type="password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} minLength={6} required autoComplete="new-password" /></label>
        <label>Repeat new password<input type="password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} minLength={6} required autoComplete="new-password" /></label>
      </div>
      <button className="btn ghost">Change password</button>
    </form>
  );
}

function Bar({ label, used, max, unlimited }) {
  const full = !unlimited && used >= max;
  const w = unlimited ? 3 : max ? Math.min(100, (used / max) * 100) : used ? 100 : 0;
  return (
    <div>
      <div className="bx" style={{ fontSize: 14, color: 'var(--ink)' }}><span>{label}</span><span>{used.toLocaleString('en-IN')} / {unlimited ? 'Unlimited' : max.toLocaleString('en-IN')}</span></div>
      <div style={{ height: 8, background: 'var(--deep)', borderRadius: 9, overflow: 'hidden' }}><div style={{ width: `${w}%`, height: '100%', background: full ? 'var(--warn)' : 'var(--acc)' }} /></div>
    </div>
  );
}

function Plan() {
  const { store, refresh } = useSession();
  const [u, setU] = useState(null);
  const [plans, setPlans] = useState([]);
  useEffect(() => {
    supabase.rpc('store_usage', { p_store: store.id }).then(({ data }) => setU(data?.[0] || null));
    supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans(data || []));
  }, [store.id, store.requested_plan_id]);
  const cur = plans.find((p) => p.id === store.plan_id);
  async function request(id) {
    const { error } = await supabase.rpc('request_plan', { p_store: store.id, p_plan: id });
    if (error) toast(friendly(error)); else { toast('Request sent to TillTalk'); refresh(); }
  }
  if (!u || !cur) return null;
  const req = plans.find((p) => p.id === store.requested_plan_id);
  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'baseline' }}><h3 style={{ flex: '1 1 auto' }}>Your plan: {cur.name}</h3><span className={'tag fixed ' + (store.status === 'active' ? 'ok' : '')}>{store.status}</span></div>
      <Bar label="Offer messages this month" used={u.mkt_used} max={u.mkt_included} />
      <Bar label="Bill and payment messages this month" used={u.util_used} max={u.util_included} />
      <Bar label="Bills this month" used={u.bills_month} max={u.max_bills} unlimited={!u.max_bills} />
      <Bar label="Customers" used={u.customers} max={u.max_customers} unlimited={!u.max_customers} />
      <div className="bx" style={{ fontSize: 15, color: 'var(--ink)' }}><span>This month so far</span><b>{inr(u.amount_due)}</b></div>
      {req && <p className="note">You asked to move to {req.name}. TillTalk will confirm it shortly.</p>}
      <div className="grid2">
        {plans.filter((p) => p.id !== cur.id).map((p) => (
          <div key={p.id} className="card" style={{ background: 'var(--deep)' }}>
            <div className="bx" style={{ color: 'var(--ink)', fontSize: 16 }}><b>{p.name}</b><b>{p.price > 0 ? inr(p.price) + '/mo' : 'Free'}</b></div>
            <span className="small mut">{p.mkt_msgs} offer + {p.util_msgs} bill messages · {p.max_customers ? p.max_customers + ' customers' : 'unlimited customers'} · {p.max_staff ? p.max_staff + ' staff' : 'owner only'}</span>
            <button className="btn ghost" disabled={store.requested_plan_id === p.id} onClick={() => request(p.id)}>{store.requested_plan_id === p.id ? 'Requested' : `Switch to ${p.name}`}</button>
          </div>
        ))}
      </div>
      <PayPlan store={store} plans={plans} />
    </section>
  );
}

function Profile({ store, owner, onSaved }) {
  const [f, setF] = useState({ name: store.name, owner_name: store.owner_name, type: store.type, city: store.city, whatsapp: store.whatsapp, gstin: store.gstin, upi_id: store.upi_id });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    const row = { ...f, gstin: f.gstin.trim().toUpperCase(), upi_id: f.upi_id.trim(), whatsapp: f.whatsapp.replace(/\D/g, '') };
    if (!owner) { delete row.name; delete row.gstin; delete row.upi_id; }   // owner-only
    if (owner && row.upi_id !== (store.upi_id || '') && row.upi_id && !/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(row.upi_id)) { toast('That doesn\'t look like a UPI ID (name@bank).'); return; }
    const { error } = await supabase.from('stores').update(row).eq('id', store.id);
    if (error) toast(friendly(error)); else { toast('Store profile saved'); onSaved(); }
  }
  return (
    <form className="card" onSubmit={save}>
      <h3>Store profile</h3>
      <div className="grid2">
        <label>Store name<input value={f.name} onChange={set('name')} required maxLength={80} disabled={!owner} /></label>
        <label>Owner<input value={f.owner_name} onChange={set('owner_name')} /></label>
        <label>Type<select value={f.type} onChange={set('type')}>{STORE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>City<input value={f.city} onChange={set('city')} /></label>
        <label>WhatsApp number<input value={f.whatsapp} onChange={set('whatsapp')} inputMode="tel" /></label>
        <label>GSTIN<input value={f.gstin} onChange={set('gstin')} maxLength={15} disabled={!owner} /></label>
        <label>UPI ID for payments<input value={f.upi_id} onChange={set('upi_id')} placeholder="yourshop@okaxis" disabled={!owner} /></label>
      </div>
      {!owner && <span className="small mut">Only the owner can change the shop name, GSTIN and UPI ID.</span>}
      <span className="small mut">Owner login: {store.phone}</span>
      <button className="btn ghost">Save profile</button>
    </form>
  );
}


function Loyalty({ store, onSaved }) {
  const st = store.settings || {};
  const L = st.loyalty || {}, R = st.referral || {};
  const [f, setF] = useState({
    lon: !!L.on, per: String(L.earn_per ?? 100), val: String(L.point_value ?? 1), min: String(L.min_redeem ?? 50),
    ron: !!R.on, disc: String(R.new_discount ?? 100), rpts: String(R.referrer_points ?? 100),
    url: st.review_url || '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  async function save(e) {
    e.preventDefault();
    const url = f.url.trim();
    if (url && !/^https:\/\/\S+$/.test(url)) { toast('The review link should start with https://'); return; }
    setBusy(true);
    const settings = {
      ...st,
      loyalty: { on: f.lon, earn_per: Math.max(1, +f.per || 100), point_value: Math.max(0, +f.val || 0), min_redeem: Math.max(0, Math.round(+f.min || 0)) },
      referral: { on: f.ron, new_discount: Math.max(0, +f.disc || 0), referrer_points: Math.max(0, Math.round(+f.rpts || 0)) },
      review_url: url,
    };
    const { error } = await supabase.from('stores').update({ settings }).eq('id', store.id);
    setBusy(false);
    if (error) toast(friendly(error)); else { toast('Saved'); onSaved?.(); }
  }
  const per = Math.max(1, +f.per || 100), val = +f.val || 0;
  return (
    <form className="card" onSubmit={save}>
      <h3>Loyalty, referrals and reviews</h3>
      <label className="sw"><input type="checkbox" checked={f.lon} onChange={set('lon')} /> <b>Loyalty points</b></label>
      {f.lon && <>
        <div className="grid2">
          <label>1 point for every (₹)<input value={f.per} onChange={set('per')} type="number" min="1" inputMode="decimal" /></label>
          <label>Each point is worth (₹)<input value={f.val} onChange={set('val')} type="number" min="0" step="0.01" inputMode="decimal" /></label>
          <label>Points needed to redeem<input value={f.min} onChange={set('min')} type="number" min="0" inputMode="numeric" /></label>
        </div>
        <p className="small mut" style={{ margin: 0 }}>Customers get back about {((val / per) * 100).toFixed(1)}% of what they spend. Points show on their WhatsApp bill, and cashiers can use them on the bill screen.</p>
      </>}
      <label className="sw"><input type="checkbox" checked={f.ron} onChange={set('ron')} /> <b>Referral rewards</b></label>
      {f.ron && <>
        <div className="grid2">
          <label>New customer gets (₹ off first bill)<input value={f.disc} onChange={set('disc')} type="number" min="0" inputMode="decimal" /></label>
          <label>Customer who referred gets (points)<input value={f.rpts} onChange={set('rpts')} type="number" min="0" inputMode="numeric" /></label>
        </div>
        <p className="small mut" style={{ margin: 0 }}>Every customer has their own code, printed on their WhatsApp bill. A friend gives the code at their first bill.{+f.rpts > 0 && !f.lon ? ' Turn on loyalty points so the referrer can use their points.' : ''}</p>
      </>}
      <label>Google review link<input value={f.url} onChange={set('url')} placeholder="https://g.page/r/…" inputMode="url" autoComplete="off" /></label>
      <p className="small mut" style={{ margin: 0 }}>Find it in your Google Business Profile: choose “Ask for reviews” and copy the link. Then switch on “Ask for a Google review” in Reminders.</p>
      <button className="btn ghost" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

function Language({ store, canStore, onSaved }) {
  async function msgLang(l) {
    const { error } = await supabase.from('stores').update({ settings: { ...(store.settings || {}), msg_lang: l } }).eq('id', store.id);
    if (error) toast(friendly(error)); else { toast('Saved'); onSaved?.(); }
  }
  return (
    <section className="card">
      <h3>Language</h3>
      <label>App language on this phone
        <select value={getLang()} onChange={(e) => setLang(e.target.value)}>{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      {canStore && <label>Language of WhatsApp bills
        <select value={store.settings?.msg_lang || 'en'} onChange={(e) => msgLang(e.target.value)}>{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>}
      <p className="small mut" style={{ margin: 0 }}>Billing, customers and the home screen are translated; other screens are still in English. Reminder and offer messages go out exactly as you write them, so write them in your customers' language.</p>
    </section>
  );
}
