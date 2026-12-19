import { t as tr, getLang } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, dstr, tstr, ago, startOfDay, MONTHS } from '../lib/format.js';
import { Icon, Loading } from '../lib/ui.jsx';
import { useAddons } from '../lib/addons.jsx';

export default function Home() {
  const { store, role, can, stores } = useSession();
  const [d, setD] = useState(null);
  const [asks, setAsks] = useState(0);
  const addons = useAddons();
  // Discount requests from cashiers, checked every 15 seconds
  useEffect(() => {
    if (!can('settings')) return;
    const look = () => supabase.from('discount_asks').select('id', { count: 'exact', head: true }).eq('store_id', store.id).eq('status', 'waiting')
      .gte('created_at', new Date(Date.now() - 6 * 36e5).toISOString()).then(({ count }) => setAsks(count || 0));
    look(); const tm = setInterval(look, 15000); return () => clearInterval(tm);
  }, [store.id]);
  // A shop that signed up through another shop's link: save who referred it
  useEffect(() => {
    let ref = null; try { ref = localStorage.getItem('tt_ref'); } catch { /* private mode */ }
    if (!ref || role !== 'owner' || store.referred_by) return;
    supabase.rpc('set_store_referrer', { p_store: store.id, p_code: ref }).then(() => { try { localStorage.removeItem('tt_ref'); } catch { /* ignore */ } });
  }, [store.id]);

  useEffect(() => {
    let live = true;
    (async () => {
      const [sum, usage, alerts, due] = await Promise.all([
        supabase.rpc('home_summary', { p_store: store.id }),
        supabase.rpc('store_usage', { p_store: store.id }),
        role === 'owner' ? supabase.from('alerts').select('id,text').eq('store_id', store.id).is('read_at', null).order('created_at', { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
        (store.packs || []).includes('jobs') ? supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('store_id', store.id).in('status', ['Received', 'In progress']).lte('due_on', new Date().toISOString().slice(0, 10)) : Promise.resolve({ count: 0 }),
      ]);
      const h = sum.data || {};
      if (live) setD({ h, bills: h.recent || [], usage: usage.data?.[0] || null, alerts: alerts.data || [], due: due.count || 0, low: h.low || 0, error: sum.error });
    })();
    return () => { live = false; };
  }, [store.id]);

  if (!d && !navigator.onLine) return (
    <>
      <p className="note">You're offline. Today's sales show here when the internet is back. You can still make bills.</p>
      <Link className="btn" to="/bill/new"><Icon.bill /> {tr('New bill')}</Link>
    </>
  );
  if (!d) return <Loading />;
  if (d.error) return <p className="err">Couldn't load your sales. Check your internet and refresh.</p>;
  const h = d.h;
  const now = new Date();
  const today = { total: +h.today, n: h.today_bills };
  const days = (h.days || []).map((v, i) => ({ s: startOfDay().getTime() - (13 - i) * 864e5, v: +v }));
  const mx = Math.max(1, ...days.map((x) => x.v));
  const creditDue = +h.credit_due;
  const u = d.usage;

  return (
    <>
      <section>
        <h2>{inr(today.total)} <span className="mut" style={{ fontWeight: 300, fontSize: 18 }}>{getLang() === 'en' ? <>today from {today.n} bill{today.n === 1 ? '' : 's'}</> : `${tr('Today')} · ${today.n} ${tr('bills')}`}</span></h2>
      </section>
      <div className="card">
        <div className="bars" aria-label="Sales, last 14 days">
          {days.map((x, i) => <div key={x.s} className={i === 13 ? 'today' : ''} style={{ height: `${Math.max(1, (x.v / mx) * 100)}%` }} title={`${dstr(x.s)}: ${inr(x.v)}`} />)}
        </div>
        <div className="bx"><span>{dstr(days[0].s)}</span><span>{tr('Sales, last 14 days')}</span><span>{tr('Today')}</span></div>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="small mut">{MONTHS[now.getMonth()]} so far</span><b>{inr(h.month)}</b></div>
        <div className="kpi"><span className="small mut">{tr('Credit pending')}</span><b>{inr(creditDue)}</b></div>
        {u && <div className="kpi"><span className="small mut">Offer messages this month</span><b>{u.mkt_used} / {u.mkt_included}</b></div>}
        {u && <div className="kpi"><span className="small mut">Bill messages this month</span><b>{u.util_used} / {u.util_included}</b></div>}
      </div>
      {(() => { const w = h.upi_wait || { count: 0 }; return w.count > 0 && w.first && (
        <Link className="card" to={`/bill/${w.first.id}`} style={{ textDecoration: 'none', color: 'inherit', borderColor: 'var(--warn)' }}>
          <b style={{ color: 'var(--warn)' }}>{w.count} UPI bill{w.count === 1 ? '' : 's'} waiting for payment confirmation</b>
          <span className="small mut">#{w.first.bill_no} · {inr(w.first.total)}. Tap to confirm once the money arrives.</span>
        </Link>); })()}
      {d.alerts.length > 0 && (
        <Link className="card" to="/alerts" style={{ textDecoration: 'none', color: 'inherit', borderColor: 'var(--acc)' }}>
          <b style={{ color: 'var(--acc)' }}>{d.alerts.length} new alert{d.alerts.length === 1 ? '' : 's'}</b>
          <span className="small mut">{d.alerts[0].text}</span>
        </Link>
      )}
      {role === 'owner' && <SetupList store={store} billed={(d.bills || []).length > 0} />}
      {asks > 0 && can('settings') && (
        <Link className="card" to="/approvals" style={{ textDecoration: 'none', color: 'inherit', borderColor: 'var(--warn)' }}>
          <b style={{ color: 'var(--warn)' }}>{asks} discount request{asks === 1 ? '' : 's'} waiting for you</b>
          <span className="small mut">A cashier is waiting at the counter. Tap to say yes or no.</span>
        </Link>
      )}
      <Link className="btn" to="/bill/new"><Icon.bill /> {tr('New bill')}</Link>
      {role !== 'owner' && <Clock />}
      <div className="tools">
        {[
          (store.packs || []).includes('tables') && ['/tables', 'Tables'],
          (store.packs || []).includes('jobs') && ['/orders', tr('Orders') + (d.due ? ` (${d.due} due)` : '')],
          ((store.packs || []).includes('appointments') || store.settings?.booking_on) && ['/appointments', 'Appointments'],
          (store.packs || []).includes('school') && ['/school', 'Students and fees'],
          (store.packs || []).includes('expiry') && ['/expiring', 'Expiring soon'],
          ['/reminders', tr('Reminders')],
          ['/offers', tr('Offers')],
          ['/cash', tr('Cash book')],
          ['/stock', tr('Stock') + (d.low ? ` (${d.low} low)` : '')],
          ['/quotes', tr('Quotes')],
          can('settings') && ['/staff-report', tr('Staff report')],
          can('settings') && ['/gst', tr('GST report')],
          can('settings') && ['/summary', 'Day summary'],
          can('settings') && ['/insights', 'Insights'],
          can('settings') && addons.has('pnl') && ['/pnl', 'Profit and loss'],
          can('settings') && addons.has('upi_match') && ['/upi-match', 'Match UPI with bank'],
          can('settings') && addons.has('transfers') && (stores || []).length > 1 && ['/transfers', 'Stock transfers'],
          ['/vouchers', 'Gift vouchers'],
          addons.has('delivery') && ['/deliveries', 'Home delivery'],
          addons.has('warranty') && ['/warranty', 'Warranty lookup'],
          role === 'owner' && addons.has('salary') && ['/salary', 'Staff salary'],
          role === 'owner' && ['/backup', 'Backup and Tally'],
          role === 'owner' && ['/alerts', tr('Alerts')],
          role === 'owner' && ['/branches', tr('Branches')],
        ].filter(Boolean).map(([to, l]) => <Link key={to} className="btn ghost" to={to}>{l}</Link>)}
      </div>
      <section>
        <h3>{tr('Recent bills')}</h3>
        <div className="list">
          {d.bills.slice(0, 8).map((b) => <BillRow key={b.id} b={b} />)}
          {!d.bills.length && <p className="empty">No bills yet. Tap New bill to make your first one.</p>}
        </div>
      </section>
    </>
  );
}

export function BillRow({ b }) {
  const tag = b.cancelled_at ? <span className="tag due">Cancelled</span>
    : b.payment_mode === 'Credit' ? <span className={'tag ' + (b.paid_at ? 'ok' : 'due')}>{b.paid_at ? 'Paid' : 'Credit'}</span>
    : (b.payment_mode === 'UPI' || (b.payment_mode === 'Split' && +b.split?.UPI > 0)) && !b.upi_confirmed_at ? <span className="tag due">UPI to confirm</span>
    : <span className="tag">{b.payment_mode}</span>;
  return (
    <Link className="item" to={`/bill/${b.id}`}>
      <div className="grow">
        <div>#{b.bill_no} · {b.customer?.name || 'Walk-in'}</div>
        <div className="small mut">{ago(b.created_at)}, {tstr(b.created_at)}</div>
      </div>
      {tag}
      <b style={b.cancelled_at ? { textDecoration: 'line-through', opacity: .6 } : null}>{inr(b.total)}</b>
    </Link>
  );
}

// Staff attendance: start and end the working day.
function Clock() {
  const { store, user } = useSession();
  const [open, setOpen] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const load = () => supabase.from('attendance').select('id,in_at').eq('store_id', store.id).eq('user_id', user.id).is('out_at', null).order('in_at', { ascending: false }).limit(1)
    .then(({ data }) => setOpen(data?.[0] || null));
  useEffect(() => { load(); }, [store.id]);
  async function go() {
    setBusy(true);
    const { error } = await supabase.rpc('clock', { p_store: store.id });
    setBusy(false);
    if (!error) load();
  }
  if (open === undefined) return null;
  return open
    ? <button className="btn ghost" onClick={go} disabled={busy}>{tr('End my day')} ({tstr(open.in_at)})</button>
    : <button className="btn ghost" onClick={go} disabled={busy}>{tr('Start my day')}</button>;
}

// New shops: what's left to set up. Hidden once everything is done, or when dismissed.
function SetupList({ store, billed }) {
  const key = 'tt_setup_hide_' + store.id;
  const [hide, setHide] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const [c, setC] = useState(null);
  useEffect(() => {
    if (hide) return;
    Promise.all([
      supabase.from('products').select('id', { count: 'exact', head: true }).eq('store_id', store.id),
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('store_id', store.id),
      supabase.from('members').select('user_id', { count: 'exact', head: true }).eq('store_id', store.id),
    ]).then(([p, cu, m]) => setC({ p: p.count || 0, cu: cu.count || 0, m: m.count || 0 }));
  }, [store.id, hide]);
  if (hide || !c) return null;
  const items = [
    ['Add your UPI ID', !!store.upi_id, '/settings'],
    ['Add your products', c.p > 0, '/settings'],
    ['Bring in your customers', c.cu > 0, '/customers/import'],
    ['Make your first bill', billed, '/bill/new'],
    ['Add your logo and address for printed bills', !!store.settings?.logo || !!store.settings?.address, '/settings'],
    ['Put up the “scan for your bill” QR', !!store.slug, '/settings'],
    ['Give your staff their own logins', c.m > 1, '/settings'],
  ];
  const done = items.filter((x) => x[1]).length;
  if (done === items.length) return null;
  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>Set up your shop · {done} of {items.length} done</b>
        <button className="chip fixed" onClick={() => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setHide(true); }}>Hide</button></div>
      <div style={{ height: 6, background: 'var(--deep)', borderRadius: 4, overflow: 'hidden' }}><div style={{ width: `${(done / items.length) * 100}%`, height: '100%', background: 'var(--good)' }} /></div>
      {items.map(([t, ok, to]) => ok
        ? <span key={t} className="small mut">✓ {t}</span>
        : <Link key={t} to={to} className="small" style={{ fontWeight: 600 }}>→ {t}</Link>)}
      <Link to="/help" className="small mut">How-to guides</Link>
    </div>
  );
}
