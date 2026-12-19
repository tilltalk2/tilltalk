import { Logo, AppIcon, PoweredBy } from '../lib/brand.jsx';
import { ThemeButton } from '../lib/lookui.jsx';
import { logOut } from '../lib/session.jsx';
import { useEffect, useState } from 'react';
import { supabase, friendly, staffFn } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr } from '../lib/format.js';
import { Loading, Confirm } from '../lib/ui.jsx';
import { Link, useParams } from 'react-router-dom';
import { Tiles, C } from '../lib/tiles.jsx';

// Meta's India rates per delivered message before 18% GST (Jan 2026 rate card).
// Your provider's fee is extra. Update these if Meta changes its prices.
const META = { mkt: 0.8631, util: 0.115, gst: 1.18 };

export default function Admin() {
  const s = useSession();
  const [stores, setStores] = useState(null);
  const [plans, setPlans] = useState([]);
  const [usage, setUsage] = useState({});
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState(null);
  const [pw, setPw] = useState(null);
  const [add, setAdd] = useState(null);
  const [pays, setPays] = useState(0);
  const { section } = useParams();
  async function resetOwner(x) {
    try { const r = await staffFn({ action: 'admin_reset_owner', store_id: x.id }); setPw({ name: x.name, phone: x.phone, pw: r.password }); }
    catch (er) { toast(er.message); }
  }

  async function load() {
    const [{ data: st }, { data: pl }] = await Promise.all([
      supabase.from('stores').select('*').order('created_at', { ascending: false }),
      supabase.from('plans').select('*').order('sort'),
    ]);
    setStores(st || []); setPlans(pl || []);
    supabase.from('plan_payments').select('id', { count: 'exact', head: true }).eq('status', 'submitted').then(({ count }) => setPays(count || 0));
    const us = {};
    await Promise.all((st || []).map(async (x) => { const { data } = await supabase.rpc('store_usage', { p_store: x.id }); us[x.id] = data?.[0]; }));
    setUsage(us);
  }
  useEffect(() => { load(); }, []);

  async function setPlan(id, plan, status) {
    const { error } = await supabase.rpc('admin_set_plan', { p_store: id, p_plan: plan, p_status: status });
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  async function extend(x) {
    const base = new Date(Math.max(Date.now(), new Date(x.free_until + 'T12:00:00').getTime()) + 7 * 864e5);
    const { error } = await supabase.rpc('admin_set_free_until', { p_store: x.id, p_until: base.toISOString().slice(0, 10) });
    if (error) toast(friendly(error)); else { toast('Free period extended by 7 days'); load(); }
  }
  async function decline(id) {
    const { error } = await supabase.from('stores').update({ requested_plan_id: null }).eq('id', id);
    if (error) toast(friendly(error)); else { toast('Request declined'); load(); }
  }

  if (!stores) return wrap(s, <Loading />);
  const reqs = stores.filter((x) => x.requested_plan_id && x.status !== 'pending');
  const waiting = stores.filter((x) => x.status === 'pending');
  const vals = Object.values(usage).filter(Boolean);
  const due = stores.filter((x) => x.status === 'active').reduce((a, x) => a + Number(usage[x.id]?.amount_due || 0), 0);
  const mk = vals.reduce((a, u) => a + u.mkt_used, 0), ut = vals.reduce((a, u) => a + u.util_used, 0);
  const cost = (mk * META.mkt + ut * META.util) * META.gst;
  const ql = q.toLowerCase();
  const shown = stores.filter((x) => !ql || [x.name, x.city, x.phone, x.owner_name, x.type].join(' ').toLowerCase().includes(ql));
  const planName = (id) => plans.find((p) => p.id === id)?.name || id;

  const sec = section || '';
  const paysWaiting = pays;
  const tiles = [
    { to: '/admin/approvals', icon: '🆕', label: 'New shops', sub: waiting.length ? `${waiting.length} waiting` : 'None waiting', color: C.pink, badge: waiting.length || null, warn: true },
    { to: '/admin/payments', icon: '💳', label: 'Payments', sub: paysWaiting ? `${paysWaiting} to confirm` : 'UPI ID, plan fees', color: C.green, badge: paysWaiting || null, warn: true },
    { to: '/admin/stores', icon: '🏪', label: 'Stores', sub: `${stores.length} shops`, color: C.blue },
    { to: '/admin/requests', icon: '⬆️', label: 'Plan requests', sub: reqs.length ? `${reqs.length} waiting` : 'None', color: C.amber, badge: reqs.length || null, warn: true },
    { to: '/admin/addons', icon: '🧩', label: 'Add-on prices', sub: 'Prices, plan bundles', color: C.violet },
    { to: '/admin/plans', icon: '⭐', label: 'Plans', sub: 'Prices and limits', color: C.amber },
    { to: '/admin/website', icon: '🌐', label: 'Website', sub: 'WhatsApp, shop stories', color: C.teal },
    { to: '/setup-sheet', icon: '📋', label: 'Setup sheet', sub: 'For shop visits', color: C.teal },
    { to: '/help', icon: '❓', label: 'Help guide', sub: 'What shops see', color: C.blue },
  ];
  const TITLES = { approvals: ['🆕', 'New shops'], payments: ['💳', 'Payments'], stores: ['🏪', 'Stores'], requests: ['⬆️', 'Plan requests'], addons: ['🧩', 'Add-on prices'], plans: ['⭐', 'Plans'], website: ['🌐', 'Website'] };

  return wrap(s, <>
    {!sec ? <>
      <div className="row" style={{ alignItems: 'center' }}>
        <h2 style={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', gap: 10 }}><Link to="/admin" aria-label="Admin home" style={{ lineHeight: 0 }}><Logo h={34} /></Link><span>admin</span></h2>
        {!s.store && <ThemeButton />}
        {!s.store && <button className="btn ghost fixed" onClick={logOut}>Log out</button>}
      </div>
      <div className="hero3">
        <span className="small mut">Due this month from active shops</span>
        <span className="big">{inr(due)}</span>
        <span className="small mut">{stores.filter((x) => x.status === 'active').length} active · {stores.filter((x) => x.status === 'trial').length} on trial · {waiting.length} waiting · {stores.filter((x) => x.status === 'suspended').length} suspended</span>
      </div>
      <div className="kpis2">
        <Link className="kpi2" to="/admin/stores" style={{ '--tc': C.blue }}><span className="ic">🏪</span><b>{stores.length}</b><span>shops</span></Link>
        <div className="kpi2" style={{ '--tc': C.green }}><span className="ic">👥</span><b>{vals.reduce((a, u) => a + u.customers, 0).toLocaleString('en-IN')}</b><span>customers across shops</span></div>
        <div className="kpi2" style={{ '--tc': C.amber }}><span className="ic">🧾</span><b>{vals.reduce((a, u) => a + u.bills_month, 0).toLocaleString('en-IN')}</b><span>bills this month</span></div>
        <div className="kpi2" style={{ '--tc': C.violet }}><span className="ic">💬</span><b>{inr(Math.round(cost))}</b><span>WhatsApp cost (est.)</span></div>
      </div>
      <Tiles items={tiles} />
    <p className="small mut" style={{ margin: 0 }}>The cost estimate uses Meta's India rates of ₹{META.mkt} per offer message and ₹{META.util} per bill message, plus 18% GST. Your WhatsApp provider's fee is extra. Only automatic messages count; there are none until WhatsApp sending is switched on.</p>
    </> : <>
      <div className="row" style={{ alignItems: 'center' }}>
        <Link className="icon" to="/admin" aria-label="Back to admin" style={{ flex: '0 0 auto', fontSize: 22, textDecoration: 'none', color: 'var(--ink)' }}>←</Link>
        <h2 style={{ flex: 1 }}><span aria-hidden="true">{TITLES[sec]?.[0]}</span> {TITLES[sec]?.[1] || 'Admin'}</h2>
      </div>
      <div className="secpage">
      {sec === 'approvals' && (waiting.length ? null : <p className="empty">No shops waiting for approval.</p>)}
    {sec === 'approvals' && waiting.length > 0 && (
      <section className="card" style={{ borderColor: 'var(--acc)' }}>
        <h3>New stores waiting for approval ({waiting.length})</h3>
        <p className="small mut" style={{ margin: 0 }}>They can log in but can't bill or add customers until you approve them.</p>
        {waiting.map((x) => (
          <div key={x.id} style={{ display: 'grid', gap: 8, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            <div><b>{x.name}</b><div className="small mut">{x.owner_name} · {x.type}{x.city ? ' · ' + x.city : ''} · {x.phone} · wants {planName(x.plan_id)}{x.gstin ? ' · GSTIN ' + x.gstin : ''} · registered {dstr(x.created_at)}</div></div>
            <div className="row">
              <button className="btn" onClick={() => setPlan(x.id, null, 'trial')}>Approve: free trial</button>
              <button className="btn ghost" onClick={() => setPlan(x.id, null, 'active')}>Approve: paying</button>
              <button className="btn danger" onClick={() => setAsk({ x, to: 'suspended' })}>Reject</button>
            </div>
          </div>
        ))}
      </section>
    )}
    {sec === 'requests' && reqs.length > 0 && (
      <section className="card">
        <h3>Plan change requests</h3>
        {reqs.map((x) => (
          <div key={x.id} className="row" style={{ alignItems: 'center' }}>
            <div><b>{x.name}</b><div className="small mut">{planName(x.plan_id)} → {planName(x.requested_plan_id)}{x.requested_at ? ` · asked ${dstr(x.requested_at)}` : ''}</div></div>
            <button className="btn fixed" onClick={() => setPlan(x.id, x.requested_plan_id, null)}>Approve</button>
            <button className="btn ghost fixed" onClick={() => decline(x.id)}>Decline</button>
          </div>
        ))}
      </section>
    )}
      {sec === 'requests' && !reqs.length && <p className="empty">No plan change requests.</p>}
      {sec === 'payments' && <Payments stores={stores} plans={plans} onDone={load} />}
      {sec === 'addons' && <AddonPrices plans={plans} onSaved={load} />}
      {sec === 'plans' && <><FreeDays /><Plans plans={plans} onSaved={load} /></>}
      {sec === 'website' && <Website />}
      {sec === 'stores' && <>
    <section style={{ display: 'grid', gap: 8 }}>
      <div className="row" style={{ alignItems: 'center' }}>
        <h3 style={{ flex: '1 1 auto' }}>Stores</h3>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, city, mobile" aria-label="Search stores" style={{ maxWidth: 280 }} />
      </div>
      <table className="stack">
        <thead><tr><th>Store</th><th>Plan</th><th>Status</th><th>Customers</th><th>Bills (month)</th><th>Messages</th><th>Due</th></tr></thead>
        <tbody>
          {shown.map((x) => {
            const u = usage[x.id];
            return (
              <tr key={x.id}>
                <td data-l="Store"><b>{x.name}</b><div className="small mut">{x.owner_name} · {x.type}{x.city ? ' · ' + x.city : ''} · {x.phone}<br />since {dstr(x.created_at)}{x.gstin ? ' · GSTIN ' + x.gstin : ''}{x.paid_until ? ` · paid until ${dstr(x.paid_until)}` : ''}{x.free_until && (x.status === 'trial' || !+(plans.find((p) => p.id === x.plan_id)?.price)) ? ` · free until ${dstr(x.free_until)}${new Date(x.free_until + 'T23:59:59') < new Date() ? ' (ended)' : ''}` : ''}<br />Code {x.ref_code}{x.referred_by ? ` · referred by ${stores.find((y) => y.id === x.referred_by)?.name || 'a shop'}` : ''}{stores.filter((y) => y.referred_by === x.id).length ? ` · referred ${stores.filter((y) => y.referred_by === x.id).length}` : ''}</div><button className="chip" style={{ marginTop: 6 }} onClick={() => resetOwner(x)}>Reset owner password</button> {x.free_until && (x.status === 'trial' || !+(plans.find((p) => p.id === x.plan_id)?.price)) && <button className="chip" style={{ marginTop: 6 }} onClick={() => extend(x)}>+7 free days</button>} <button className="chip" style={{ marginTop: 6 }} onClick={() => setAdd(x)}>Add-ons{+x.addon_discount_pct ? ` (${+x.addon_discount_pct}% off)` : ''}</button></td>
                <td data-l="Plan"><select value={x.plan_id} onChange={(e) => setPlan(x.id, e.target.value, null)} aria-label={`Plan for ${x.name}`}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                <td data-l="Status">
                  <select value={x.status} onChange={(e) => setPlan(x.id, null, e.target.value)} aria-label={`Status for ${x.name}`}>{['pending', 'trial', 'active', 'suspended'].map((t) => <option key={t} value={t}>{t === 'pending' ? 'waiting' : t}</option>)}</select>
                  {x.status === 'pending' ? null : x.status === 'suspended'
                    ? <button className="btn" style={{ marginTop: 6, minHeight: 36, padding: '4px 12px' }} onClick={() => setAsk({ x, to: 'active' })}>Release</button>
                    : <button className="btn danger" style={{ marginTop: 6, minHeight: 36, padding: '4px 12px' }} onClick={() => setAsk({ x, to: 'suspended' })}>Suspend</button>}
                </td>
                <td data-l="Customers">{u ? `${u.customers}${u.max_customers ? ' / ' + u.max_customers : ''}` : '…'}</td>
                <td data-l="Bills (month)">{u ? u.bills_month : '…'}</td>
                <td data-l="Messages">{u ? <>Offers {u.mkt_used}/{u.mkt_included}<br />Bills {u.util_used}/{u.util_included}</> : '…'}</td>
                <td data-l="Due"><b>{u ? inr(u.amount_due) : '…'}</b></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!shown.length && <p className="empty">No stores found.</p>}
      <p className="note">Waiting and suspended stores can log in but can't use TillTalk. Trial stores aren't counted in "Due this month".</p>
    </section>
      </>}
      </div>
    </>}
    {add && <StoreAddons x={add} onClose={() => { setAdd(null); load(); }} />}
    {pw && (
      <div className="modal" role="dialog" aria-modal="true">
        <div className="card">
          <p style={{ margin: 0 }}>New password for the owner of <b>{pw.name}</b> (login {pw.phone}). Share it with them and ask them to change it in Settings. It won't be shown again.</p>
          <p className="big" style={{ margin: 0, letterSpacing: '.06em' }}>{pw.pw}</p>
          <button className="btn" onClick={() => setPw(null)}>Done</button>
        </div>
      </div>
    )}
    {ask && <Confirm
      text={ask.to === 'suspended'
        ? (ask.x.status === 'pending' ? `Reject ${ask.x.name}? The store is put on hold and can't be used. You can release it later if you change your mind.` : `Suspend ${ask.x.name}? The owner and all staff are locked out straight away. Their data is kept, and you can release the store at any time.`)
        : `Release ${ask.x.name}? It becomes Active and everyone can log in again with all their data.`}
      yes={ask.to === 'suspended' ? (ask.x.status === 'pending' ? 'Reject store' : 'Suspend store') : 'Release store'}
      onYes={async () => { const a = ask; setAsk(null); await setPlan(a.x.id, null, a.to); }}
      onNo={() => setAsk(null)} />}
  </>);
}

const wrap = (s, body) => (s.store ? body : <main>{body}</main>);

const FIELDS = [
  ['price', 'Price ₹/month', 1], ['max_staff', 'Staff logins', 1],
  ['mkt_msgs', 'Offer messages/month', 1], ['extra_mkt', 'Extra offer message ₹', 0.01],
  ['util_msgs', 'Bill messages/month', 1], ['extra_util', 'Extra bill message ₹', 0.01],
  ['max_customers', 'Customers', 1], ['max_bills', 'Bills/month', 1],
];

function Plans({ plans, onSaved }) {
  const [adding, setAdding] = useState(false);
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <div className="row" style={{ alignItems: 'center' }}>
        <h3 style={{ flex: '1 1 auto' }}>Plans and limits</h3>
        <button className="btn ghost fixed" onClick={() => setAdding(true)} disabled={adding}>Add plan</button>
      </div>
      <p className="small mut" style={{ margin: 0 }}>Offer messages are WhatsApp "marketing" messages (offers, win-back, birthdays). Bill messages are "utility" messages (bills, payment reminders, order updates). After the included messages, a store pays the extra price per message, or sending stops if the extra price is 0. For customers and bills, 0 means unlimited; for staff, 0 means owner only. Changes apply to every store on that plan straight away.</p>
      <div className="grid2">
        {plans.map((p) => <PlanForm key={p.id} plan={p} onSaved={onSaved} />)}
        {adding && <PlanForm plan={null} sort={plans.length} onSaved={() => { setAdding(false); onSaved(); }} onCancel={() => setAdding(false)} />}
      </div>
    </section>
  );
}

function PlanForm({ plan, sort, onSaved, onCancel }) {
  const blank = { id: '', name: '', price: 0, max_staff: 0, mkt_msgs: 0, extra_mkt: 0, util_msgs: 0, extra_util: 0, max_customers: 0, max_bills: 0, auto_reminders: true, offers: false, active: true };
  const [f, setF] = useState(plan ? { ...plan } : blank);
  const [busy, setBusy] = useState(false);
  const fullCost = ((+f.mkt_msgs || 0) * META.mkt + (+f.util_msgs || 0) * META.util) * META.gst;

  async function save(e) {
    e.preventDefault();
    const row = { name: f.name.trim(), auto_reminders: !!f.auto_reminders, offers: !!f.offers, active: !!f.active };
    for (const [k] of FIELDS) row[k] = Math.max(0, Number(f[k]) || 0);
    setBusy(true);
    let error;
    if (plan) ({ error } = await supabase.from('plans').update(row).eq('id', plan.id));
    else {
      const id = f.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan';
      ({ error } = await supabase.from('plans').insert({ ...row, id, sort }));
    }
    setBusy(false);
    if (error) toast(friendly(error)); else { toast(`${row.name} saved`); onSaved(); }
  }

  return (
    <form className="card" onSubmit={save}>
      <label>Plan name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={30} /></label>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
        {FIELDS.map(([k, l, step]) => (
          <label key={k}>{l}<input type="number" min="0" step={step} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
        ))}
      </div>
      <label className="sw"><input type="checkbox" checked={!!f.auto_reminders} onChange={(e) => setF({ ...f, auto_reminders: e.target.checked })} /> Automatic reminders</label>
      <label className="sw"><input type="checkbox" checked={!!f.offers} onChange={(e) => setF({ ...f, offers: e.target.checked })} /> Offer campaigns</label>
      <label className="sw"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Shown to stores</label>
      <span className="small mut">Your WhatsApp cost if a store uses every included message: about {inr(Math.round(fullCost))}{+f.price ? `, against ${inr(f.price)} it pays you` : ''}.</span>
      <div className="row">
        <button className="btn ghost" disabled={busy}>{busy ? 'Saving…' : plan ? `Save ${plan.name}` : 'Create plan'}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

// Plan fees paid by UPI: TillTalk's UPI ID, and payments to confirm.
function Payments({ stores, plans, onDone }) {
  const [upi, setUpi] = useState(null);
  const [list, setList] = useState([]);
  const load = () => {
    supabase.from('platform_settings').select('value').eq('key', 'upi').maybeSingle().then(({ data }) => setUpi(data?.value?.id || ''));
    supabase.from('plan_payments').select('*').order('created_at', { ascending: false }).limit(50).then(({ data }) => setList(data || []));
  };
  useEffect(() => { load(); }, []);
  async function saveUpi(e) {
    e.preventDefault();
    const v = upi.trim();
    if (v && !/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(v)) { toast('That doesn\'t look like a UPI ID'); return; }
    const { error } = await supabase.from('platform_settings').upsert({ key: 'upi', value: { id: v } });
    if (error) toast(friendly(error)); else toast('Saved');
  }
  async function decide(x, ok) {
    const { error } = await supabase.rpc('admin_decide_payment', { p_payment: x.id, p_ok: ok });
    if (error) toast(friendly(error)); else { toast(ok ? 'Confirmed: plan extended' : 'Rejected'); load(); onDone(); }
  }
  if (upi === null) return null;
  const name = (id) => stores.find((s) => s.id === id)?.name || '?';
  return (
    <section className="card">
      <h3>Plan fees by UPI</h3>
      <form className="row" onSubmit={saveUpi} style={{ gap: 8 }}>
        <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="TillTalk's UPI ID, e.g. tilltalk@okaxis" aria-label="TillTalk UPI ID" style={{ flex: 1 }} />
        <button className="btn ghost fixed">Save</button>
      </form>
      <span className="small mut">Shop owners see a QR for this UPI ID in Settings → Plan, pay, and send the UPI reference. Check the money arrived in your bank app, then confirm here.</span>
      {list.map((x) => (
        <div className="bx" key={x.id} style={{ color: 'var(--ink)', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>{name(x.store_id)} · {x.addon_id ? `Add-on: ${x.addon_id}` : plans.find((p) => p.id === x.plan_id)?.name} · {x.months === 12 ? '1 year' : '1 month'} · <b>{inr(x.amount)}</b><br /><span className="small mut">UTR {x.utr} · {dstr(x.created_at)}</span></span>
          {x.status === 'submitted'
            ? <><button className="chip" onClick={() => decide(x, true)}>Money received</button><button className="chip" onClick={() => decide(x, false)}>Not received</button></>
            : <span className={'tag ' + (x.status === 'confirmed' ? 'ok' : 'due')}>{x.status}</span>}
        </div>
      ))}
    </section>
  );
}

// Add-on prices, and which plans include each one.
function AddonPrices({ plans, onSaved }) {
  const [list, setList] = useState(null);
  const load = () => supabase.from('addons').select('*').order('sort').then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, []);
  async function price(a, v) {
    const { error } = await supabase.from('addons').update({ price: Math.max(0, +v || 0) }).eq('id', a.id);
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  async function inPlan(p, id, on) {
    const next = on ? [...new Set([...(p.addons || []), id])] : (p.addons || []).filter((x) => x !== id);
    const { error } = await supabase.from('plans').update({ addons: next }).eq('id', p.id);
    if (error) toast(friendly(error)); else { toast('Saved'); onSaved(); }
  }
  if (!list) return null;
  const paid = plans.filter((p) => +p.price > 0);
  return (
    <section className="card">
      <h3>Add-ons and prices</h3>
      <span className="small mut">Price per month (yearly = 10 months). ₹0 makes it free for every shop. Tick a plan to include the add-on in it.</span>
      <div className="scroll"><table className="t">
        <thead><tr><th>Add-on</th><th>₹/month</th>{paid.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
        <tbody>{list.map((a) => (
          <tr key={a.id}>
            <td>{a.name}</td>
            <td><input aria-label={`Price of ${a.name}`} type="number" min="0" defaultValue={+a.price} style={{ width: 80 }} onBlur={(e) => +e.target.value !== +a.price && price(a, e.target.value)} /></td>
            {paid.map((p) => <td key={p.id}><input type="checkbox" aria-label={`${a.name} included in ${p.name}`} checked={(p.addons || []).includes(a.id)} onChange={(e) => inPlan(p, a.id, e.target.checked)} /></td>)}
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

// One shop: discount on all add-ons, special prices, switch add-ons on or off.
function StoreAddons({ x, onClose }) {
  const [d, setD] = useState(null);
  const [disc, setDisc] = useState(String(+x.addon_discount_pct || 0));
  const load = () => Promise.all([
    supabase.from('addons').select('*').order('sort'),
    supabase.from('store_addons').select('*').eq('store_id', x.id),
    supabase.from('store_addon_prices').select('*').eq('store_id', x.id),
  ]).then(([a, s, p]) => setD({ list: a.data || [], own: s.data || [], prices: p.data || [] }));
  useEffect(() => { load(); }, [x.id]);
  async function saveDisc() {
    const { error } = await supabase.from('stores').update({ addon_discount_pct: Math.min(100, Math.max(0, +disc || 0)) }).eq('id', x.id);
    if (error) toast(friendly(error)); else toast('Discount saved');
  }
  async function special(a, v) {
    const { error } = v === '' ? await supabase.from('store_addon_prices').delete().eq('store_id', x.id).eq('addon_id', a.id)
      : await supabase.from('store_addon_prices').upsert({ store_id: x.id, addon_id: a.id, price: Math.max(0, +v) });
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  async function turn(a, until) {
    const { error } = until === 'off' ? await supabase.from('store_addons').delete().eq('store_id', x.id).eq('addon_id', a.id)
      : await supabase.from('store_addons').upsert({ store_id: x.id, addon_id: a.id, until: until || null, note: 'Given by TillTalk' });
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  const in30 = () => { const t = new Date(); t.setDate(t.getDate() + 30); return t.toISOString().slice(0, 10); };
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Add-ons for ${x.name}`}>
      <div className="card" style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3>Add-ons · {x.name}</h3>
        <div className="row" style={{ gap: 8, alignItems: 'end' }}>
          <label style={{ flex: 1 }}>Discount on all add-ons (%)<input type="number" min="0" max="100" value={disc} onChange={(e) => setDisc(e.target.value)} /></label>
          <button className="btn ghost fixed" onClick={saveDisc}>Save</button>
        </div>
        {!d ? <Loading /> : d.list.map((a) => {
          const own = d.own.find((o) => o.addon_id === a.id), sp = d.prices.find((o) => o.addon_id === a.id);
          const on = own && (!own.until || own.until >= new Date().toISOString().slice(0, 10));
          return (
            <div key={a.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'grid', gap: 6 }}>
              <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{a.name}</b><span className={'tag ' + (on ? 'ok' : '')}>{on ? (own.until ? `on till ${dstr(own.until)}` : 'on, no end') : 'off'}</span></div>
              <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="small mut">List ₹{+a.price} · special ₹</span>
                <input aria-label={`Special price of ${a.name}`} type="number" min="0" defaultValue={sp ? +sp.price : ''} placeholder="—" style={{ width: 80 }} onBlur={(e) => (e.target.value === '' ? !!sp : !sp || +e.target.value !== +sp.price) && special(a, e.target.value)} />
                <button className="chip" onClick={() => turn(a, in30())}>On 30 days</button>
                <button className="chip" onClick={() => turn(a, null)}>On, no end</button>
                {own && <button className="chip" onClick={() => turn(a, 'off')}>Off</button>}
              </div>
            </div>
          );
        })}
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

// What visitors see on tilltalk.in: the WhatsApp chat button and shop owner stories.
function Website() {
  const [num, setNum] = useState('');
  const [stories, setStories] = useState(null);
  const [f, setF] = useState({ name: '', shop: '', city: '', quote: '' });
  useEffect(() => {
    supabase.rpc('site_info').then(({ data, error }) => {
      if (error) { toast('Run database script 15 in Supabase to edit the website.'); setStories([]); return; }
      setNum((data?.whatsapp || '').replace(/^91/, '')); setStories(data?.stories || []);
    });
  }, []);
  async function save(key, value, msg = 'Saved') {
    const { error } = await supabase.rpc('admin_set_site', { p_key: key, p_value: value });
    if (error) { toast(friendly(error)); return false; }
    toast(msg); return true;
  }
  const saveStories = async (list) => { if (await save('site_stories', list)) setStories(list); };
  if (!stories) return <Loading />;
  return <>
    <p className="small mut" style={{ margin: 0 }}>What visitors see on <a href="/" target="_blank" rel="noopener">the TillTalk website</a>.</p>
    <section className="card">
      <h3>WhatsApp chat button</h3>
      <span className="small mut">Shows as a green button on every part of the website. Leave empty to hide it.</span>
      <form className="row" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); const d = num.replace(/\D/g, '').slice(-10); save('site_whatsapp', { number: d ? '91' + d : '' }); }}>
        <label>Mobile number<input inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} placeholder="10-digit mobile" /></label>
        <button className="btn fixed">Save</button>
      </form>
    </section>
    <section className="card">
      <h3>Shop owner stories</h3>
      <span className="small mut">Short quotes from real shops using TillTalk, with their permission. The section stays hidden on the website until you add one.</span>
      {stories.map((s, i) => (
        <div key={i} className="item" style={{ cursor: 'default', alignItems: 'start' }}>
          <div className="grow">“{s.quote}”<div className="small mut">{s.name} · {[s.shop, s.city].filter(Boolean).join(', ')}{s.hidden ? ' · hidden' : ''}</div></div>
          <button className="chip" onClick={() => saveStories(stories.map((x, j) => j === i ? { ...x, hidden: !x.hidden } : x))}>{s.hidden ? 'Show' : 'Hide'}</button>
          <button className="chip" onClick={() => saveStories(stories.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <form style={{ display: 'grid', gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!f.quote.trim() || !f.name.trim()) return toast('Add a name and a quote'); await saveStories([...stories, { name: f.name.trim(), shop: f.shop.trim(), city: f.city.trim(), quote: f.quote.trim().slice(0, 280) }]); setF({ name: '', shop: '', city: '', quote: '' }); }}>
        <div className="row">
          <label>Owner's name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Shop<input value={f.shop} onChange={(e) => setF({ ...f, shop: e.target.value })} /></label>
          <label>City<input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></label>
        </div>
        <label>What they said<textarea maxLength={280} value={f.quote} onChange={(e) => setF({ ...f, quote: e.target.value })} placeholder="Udhaar comes back on time now, and customers love the WhatsApp bills." /></label>
        <button className="btn" disabled={stories.length >= 12}>Add story</button>
      </form>
    </section>
  </>;
}

// How long new shops can use the Free plan (and free trials) before they must pay.
function FreeDays() {
  const [d, setD] = useState('');
  useEffect(() => { supabase.rpc('site_info').then(({ data }) => setD(String(data?.free_days || 7))); }, []);
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('admin_set_free_days', { p_days: +d });
    toast(error ? (/function|schema cache/.test(error.message) ? 'Run database script 17 in Supabase first.' : friendly(error)) : 'Saved');
  }
  return (
    <section className="card">
      <h3>Free period</h3>
      <span className="small mut">How many days a new shop can use the Free plan, or a free trial of a paid plan, after you approve it. Change the Free plan's bills and WhatsApp messages in its plan below. You can give one shop more days from Stores.</span>
      <form className="row" style={{ alignItems: 'end' }} onSubmit={save}>
        <label>Free days<input type="number" min="1" max="365" value={d} onChange={(e) => setD(e.target.value)} /></label>
        <button className="btn fixed">Save</button>
      </form>
    </section>
  );
}
