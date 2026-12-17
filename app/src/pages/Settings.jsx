import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, STORE_TYPES, GST_RATES } from '../lib/format.js';
import Staff from './Staff.jsx';

export default function Settings() {
  const s = useSession();
  const { store } = s;
  return (
    <>
      <h2>Settings</h2>
      <Account />
      {s.can('plan') && <Plan />}
      {s.can('staff') && <Staff />}
      {s.can('settings') && <Profile store={store} onSaved={s.refresh} />}
      {s.can('settings') && <Products storeId={store.id} />}
      <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Log out</button>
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
    </section>
  );
}

function Profile({ store, onSaved }) {
  const [f, setF] = useState({ name: store.name, owner_name: store.owner_name, type: store.type, city: store.city, whatsapp: store.whatsapp, gstin: store.gstin, upi_id: store.upi_id });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.from('stores').update({ ...f, gstin: f.gstin.trim().toUpperCase(), upi_id: f.upi_id.trim(), whatsapp: f.whatsapp.replace(/\D/g, '') }).eq('id', store.id);
    if (error) toast(friendly(error)); else { toast('Store profile saved'); onSaved(); }
  }
  return (
    <form className="card" onSubmit={save}>
      <h3>Store profile</h3>
      <div className="grid2">
        <label>Store name<input value={f.name} onChange={set('name')} required maxLength={80} /></label>
        <label>Owner<input value={f.owner_name} onChange={set('owner_name')} /></label>
        <label>Type<select value={f.type} onChange={set('type')}>{STORE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>City<input value={f.city} onChange={set('city')} /></label>
        <label>WhatsApp number<input value={f.whatsapp} onChange={set('whatsapp')} inputMode="tel" /></label>
        <label>GSTIN<input value={f.gstin} onChange={set('gstin')} maxLength={15} /></label>
        <label>UPI ID for payments<input value={f.upi_id} onChange={set('upi_id')} placeholder="yourshop@okaxis" /></label>
      </div>
      <span className="small mut">Owner login: {store.phone}</span>
      <button className="btn ghost">Save profile</button>
    </form>
  );
}

function Products({ storeId }) {
  const [list, setList] = useState([]);
  const [f, setF] = useState({ name: '', price: '', cost: '', gst: '5' });
  const load = () => supabase.from('products').select('*').eq('store_id', storeId).eq('active', true).order('name').then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [storeId]);
  async function add(e) {
    e.preventDefault();
    const { error } = await supabase.from('products').insert({ store_id: storeId, name: f.name.trim(), price: +f.price, cost: f.cost === '' ? null : +f.cost, gst_rate: +f.gst });
    if (error) toast(friendly(error)); else { setF({ name: '', price: '', cost: '', gst: f.gst }); load(); }
  }
  async function remove(p) {
    const { error } = await supabase.from('products').update({ active: false }).eq('id', p.id);
    if (error) toast(friendly(error)); else load();
  }
  return (
    <section className="card">
      <h3>Products and prices</h3>
      <div className="list">
        {list.map((p) => (
          <div className="item" key={p.id} style={{ cursor: 'default' }}>
            <div className="grow">{p.name}<div className="small mut">{p.cost != null ? 'Cost ' + inr(p.cost) + ' · ' : ''}GST {+p.gst_rate}%</div></div>
            <b>{inr(p.price)}</b>
            <button className="chip" onClick={() => remove(p)} aria-label={`Remove ${p.name}`}>Remove</button>
          </div>
        ))}
        {!list.length && <p className="empty">No products yet.</p>}
      </div>
      <form className="row3" style={{ gridTemplateColumns: 'minmax(0,2fr) repeat(3,minmax(0,1fr)) auto' }} onSubmit={add}>
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Product" aria-label="Product name" required />
        <input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} type="number" step="0.01" min="0" placeholder="Price" aria-label="Price incl. GST" required />
        <input value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} type="number" step="0.01" min="0" placeholder="Cost" aria-label="Cost price (optional)" />
        <select value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })} aria-label="GST rate">{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select>
        <button className="btn ghost">Add</button>
      </form>
      <span className="small mut">Prices include GST. Since September 2025 the main GST rates are 0%, 5%, 18% and 40% (3% for gold). Check the right rate for each item with your accountant.</span>
    </section>
  );
}
