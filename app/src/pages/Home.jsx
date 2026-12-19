import { useSimple } from '../lib/useui.js';
import { sayAmount, canSpeak } from '../lib/uimode.js';
import { FreeBanner } from '../lib/freeplan.jsx';
import { t as tr, getLang } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, dstr, tstr, ago, startOfDay, MONTHS } from '../lib/format.js';
import { Icon, Loading } from '../lib/ui.jsx';
import { useAddons } from '../lib/addons.jsx';
import { Tiles, C } from '../lib/tiles.jsx';

export default function Home() {
  const { store, role, can, stores } = useSession();
  const [d, setD] = useState(null);
  const [asks, setAsks] = useState(0);
  const [web, setWeb] = useState({ n: 0 });
  const addons = useAddons();
  const simple = useSimple();
  // Discount requests from cashiers, checked every 15 seconds
  useEffect(() => {
    if (!can('settings')) return;
    const look = () => supabase.from('discount_asks').select('id', { count: 'exact', head: true }).eq('store_id', store.id).eq('status', 'waiting')
      .gte('created_at', new Date(Date.now() - 6 * 36e5).toISOString()).then(({ count }) => setAsks(count || 0));
    look(); const tm = setInterval(look, 15000); return () => clearInterval(tm);
  }, [store.id]);
  // New orders from the online shop page, checked every 15 seconds. They stay until someone taps "Got it".
  useEffect(() => {
    const look = () => supabase.from('web_orders').select('order_no,name,total,created_at', { count: 'exact' }).eq('store_id', store.id).eq('status', 'new').order('created_at').limit(1)
      .then(({ data, count, error }) => { if (!error) setWeb({ n: count || 0, first: data?.[0] }); });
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
  if (simple) return <SimpleHome today={today} creditDue={creditDue} web={web} alerts={d.alerts} storeId={store.id} asks={asks} />;

  return (
    <>
      <FreeBanner storeId={store.id} />
      {can('settings') && <MsgLow u={u} />}
      <div className="hero3">
        <span className="small mut">{getLang() === 'en' ? 'Today' : tr('Today')} · {today.n} {getLang() === 'en' ? `bill${today.n === 1 ? '' : 's'}` : tr('bills')}</span>
        <span className="big">{inr(today.total)}</span>
        <div className="bars" aria-label="Sales, last 14 days" style={{ height: 90 }}>
          {days.map((x, i) => <div key={x.s} className={i === 13 ? 'today' : ''} style={{ height: `${Math.max(1, (x.v / mx) * 100)}%` }} title={`${dstr(x.s)}: ${inr(x.v)}`} />)}
        </div>
        <div className="bx small"><span>{dstr(days[0].s)}</span><span>{tr('Sales, last 14 days')}</span><span>{tr('Today')}</span></div>
      </div>
      <div className="quick">
        <Link className="btn" to="/bill/new"><Icon.bill /> {tr('New bill')}</Link>
        <Link className="btn ghost" to="/customers" aria-label={tr('Customers')}><Icon.cust /></Link>
        <Link className="btn ghost" to="/reminders" aria-label={tr('Reminders')}>🔔</Link>
      </div>
      <div className="kpis2">
        <Link className="kpi2" to={can('settings') ? '/insights' : '/'} style={{ '--tc': C.blue }}><span className="ic">📈</span><b>{inr(h.month)}</b><span>{MONTHS[now.getMonth()]} so far</span></Link>
        <Link className="kpi2" to="/reminders" style={{ '--tc': C.amber }}><span className="ic">📒</span><b>{inr(creditDue)}</b><span>{tr('Credit pending')}</span></Link>
        <Link className="kpi2" to="/stock" style={{ '--tc': d.low ? C.red : C.green }}><span className="ic">📦</span><b>{d.low || 0}</b><span>{d.low ? 'items running low' : 'stock is fine'}</span></Link>
        {u ? <div className="kpi2" style={{ '--tc': C.violet }}><span className="ic">💬</span><b>{u.util_used + u.mkt_used}</b><span>messages this month</span></div>
          : <Link className="kpi2" to="/offers" style={{ '--tc': C.violet }}><span className="ic">🎯</span><b>Offers</b><span>bring customers back</span></Link>}
      </div>
      {web.n > 0 && (
        <Link className="card neworder" to="/online-orders" style={{ textDecoration: 'none', color: 'inherit' }}>
          <b>🛍️ {web.n} new online order{web.n === 1 ? '' : 's'}</b>
          {web.first && <span className="small mut">#{web.first.order_no} from {web.first.name} · {inr(web.first.total)}. Tap to see and say "Got it".</span>}
        </Link>
      )}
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
      {role !== 'owner' && <Clock />}
      {(() => {
        const P = store.packs || [];
        const groups = [
          ['Sell', [
            P.includes('tables') && { to: '/tables', icon: '🍽️', label: 'Tables', color: C.amber },
            P.includes('jobs') && { to: '/orders', icon: '🧵', label: tr('Orders'), color: C.violet, badge: d.due || null, warn: true },
            (P.includes('appointments') || store.settings?.booking_on) && { to: '/appointments', icon: '📅', label: 'Appointments', color: C.teal },
            (addons.has('online') || web.n > 0) && { to: '/online-orders', icon: '🛍️', label: 'Online orders', color: C.pink, badge: web.n || null, warn: true },
            addons.has('delivery') && { to: '/deliveries', icon: '🛵', label: 'Home delivery', color: C.green },
            { to: '/quotes', icon: '📝', label: tr('Quotes'), color: C.blue },
            { to: '/vouchers', icon: '🎁', label: 'Gift vouchers', color: C.pink },
          ]],
          ['Customers', [
            { to: '/reminders', icon: '🔔', label: tr('Reminders'), color: C.amber },
            { to: '/offers', icon: '🎯', label: tr('Offers'), color: C.pink },
            { to: '/customers', icon: '👥', label: tr('Customers'), color: C.blue },
            P.includes('school') && { to: '/school', icon: '🎓', label: 'Students and fees', color: C.violet },
            addons.has('warranty') && { to: '/warranty', icon: '🛡️', label: 'Warranty', color: C.teal },
          ]],
          ['Money', [
            { to: '/cash', icon: '💵', label: tr('Cash book'), color: C.green },
            can('settings') && { to: '/summary', icon: '🗓️', label: 'Day summary', color: C.blue },
            can('settings') && addons.has('pnl') && { to: '/pnl', icon: '💹', label: 'Profit and loss', color: C.green },
            can('settings') && addons.has('upi_match') && { to: '/upi-match', icon: '🏦', label: 'Match UPI', color: C.teal },
            can('settings') && { to: '/gst', icon: '🧾', label: tr('GST report'), color: C.amber },
            role === 'owner' && { to: '/backup', icon: '💾', label: 'Backup, Tally', color: C.violet },
          ]],
          ['Stock', [
            { to: '/stock', icon: '📦', label: tr('Stock'), color: C.amber, badge: d.low || null, warn: true },
            can('settings') && { to: '/reorder', icon: '🚚', label: 'Reorder', color: C.blue },
            P.includes('expiry') && { to: '/expiring', icon: '⏳', label: 'Expiring', color: C.red },
            can('settings') && addons.has('transfers') && (stores || []).length > 1 && { to: '/transfers', icon: '🔁', label: 'Transfers', color: C.teal },
          ]],
          ['Shop', [
            can('settings') && { to: '/insights', icon: '📊', label: 'Insights', color: C.pink },
            can('settings') && { to: '/staff-report', icon: '🧑‍💼', label: tr('Staff report'), color: C.violet },
            role === 'owner' && addons.has('salary') && { to: '/salary', icon: '💰', label: 'Salary', color: C.green },
            role === 'owner' && { to: '/alerts', icon: '🚨', label: tr('Alerts'), color: C.red, badge: d.alerts.length || null },
            role === 'owner' && { to: '/branches', icon: '🏬', label: tr('Branches'), color: C.blue },
            { to: '/settings', icon: '⚙️', label: tr('Settings'), color: C.teal },
          ]],
        ];
        return groups.map(([g, items]) => items.some(Boolean) && <section key={g} style={{ display: 'grid', gap: 10 }}><h3 className="grouph">{g}</h3><Tiles items={items} /></section>);
      })()}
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
      {items.filter((x) => !x[1]).map(([t, , to]) => <Link key={t} to={to} className="small" style={{ fontWeight: 600 }}>→ {t}</Link>)}
      <Link to="/help" className="small mut">How-to guides</Link>
    </div>
  );
}

// Owner and managers: WhatsApp messages in this month's plan running low (75%), almost used up (90%), used up.
function MsgLow({ u }) {
  if (!u) return null;
  const rows = [['Bill and reminder messages', u.util_used, u.util_included, u.extra_util], ['Offer messages', u.mkt_used, u.mkt_included, u.extra_mkt]]
    .filter(([, used, inc]) => inc > 0 && used >= Math.ceil(inc * 0.75));
  if (!rows.length) return null;
  const full = rows.some(([, used, inc]) => used >= inc);
  return (
    <Link to="/settings/plan" className={'card freebar' + (full ? ' over' : '')} style={{ textDecoration: 'none', color: 'inherit' }}>
      <b>{full ? 'WhatsApp messages used up' : 'WhatsApp messages running low'}</b>
      <div className="freemeters">
        {rows.map(([label, used, inc, extra]) => (
          <div className="meter" key={label}>
            <span className="small">{label}: <b>{Math.max(0, inc - used)}</b> of {inc} left</span>
            <span className="bar"><span style={{ width: `${Math.max(0, Math.min(100, ((inc - used) / inc) * 100))}%` }} /></span>
            {used >= inc && <span className="small mut">{+extra > 0 ? `Extra ones cost ₹${+extra} each this month.` : 'More can go out next month.'}</span>}
          </div>
        ))}
      </div>
      <span className="small mut">Messages reset on the 1st. Move to a bigger plan for more.</span>
    </Link>
  );
}

// Simple screen: big pictures and words, the few things a shop does every day, and a speaker button.
function SimpleHome({ today, creditDue, web, alerts, storeId, asks }) {
  const lang = getLang();
  const T = [
    { to: '/reminders', ic: '📒', label: tr('Credit pending'), sub: inr(creditDue), c: C.amber },
    { to: '/customers', ic: '👥', label: tr('Customers'), c: C.blue },
    { to: '/stock', ic: '📦', label: tr('Stock'), c: C.green },
    { to: '/cash', ic: '💵', label: tr('Cash book'), c: C.teal },
    { to: '/reminders', ic: '🔔', label: tr('Reminders'), c: C.pink },
    { to: '/settings', ic: '⚙️', label: tr('Settings'), c: C.violet },
  ];
  return (
    <div className="shome">
      <FreeBanner storeId={storeId} />
      {web.n > 0 && <Link className="card neworder" to="/online-orders" style={{ textDecoration: 'none', color: 'inherit' }}><b>🛍️ {web.n} {web.n === 1 ? 'new online order' : 'new online orders'}</b></Link>}
      {asks > 0 && <Link className="card freebar" to="/approvals" style={{ textDecoration: 'none', color: 'inherit' }}><b>✋ {asks} discount request{asks === 1 ? '' : 's'}</b></Link>}
      {alerts.length > 0 && <Link className="card" to="/alerts" style={{ textDecoration: 'none', color: 'inherit', borderColor: 'var(--acc)' }}><b>⚠️ {alerts.length} {tr('Alerts')}</b><span className="small mut">{alerts[0].text}</span></Link>}
      <div className="stoday">
        <span>{tr('Today')}</span>
        <b>{inr(today.total)}</b>
        <span className="small mut">🧾 {today.n}</span>
        {canSpeak() && <button className="speak" onClick={() => sayAmount(today.total, lang)} aria-label="Hear today's sales">🔊</button>}
      </div>
      <Link className="snew" to="/bill/new"><span aria-hidden="true">🧾</span>{tr('New bill')}</Link>
      <div className="sgrid">
        {T.map((x) => <Link key={x.ic} to={x.to} className="stile" style={{ '--tc': x.c }}><span className="si" aria-hidden="true">{x.ic}</span><b>{x.label}</b>{x.sub && <span>{x.sub}</span>}</Link>)}
      </div>
    </div>
  );
}
