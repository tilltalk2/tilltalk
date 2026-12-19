import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, localDate, dstr, waLink } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hr = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const shift = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return localDate(x); };
const pctChange = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

function useInsights(storeId, from, to) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; setD(null); setErr('');
    supabase.rpc('insights', { p_store: storeId, p_from: from, p_to: to }).then(({ data, error }) => { if (!live) return; if (error) setErr(friendly(error)); else setD(data); });
    return () => { live = false; };
  }, [storeId, from, to]);
  return [d, err];
}

function Bars({ rows, label, val = 'sales' }) {
  const mx = Math.max(1, ...rows.map((r) => +r[val]));
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {rows.map((r) => (
        <div key={r.k} style={{ display: 'grid', gridTemplateColumns: '56px 1fr 90px', gap: 8, alignItems: 'center', fontSize: 14 }}>
          <span className="mut">{r.k}</span>
          <div style={{ height: 12, background: 'var(--deep)', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: `${(+r[val] / mx) * 100}%`, height: '100%', background: 'var(--acc)' }} /></div>
          <span style={{ textAlign: 'right' }}>{inr(r[val])}</span>
        </div>
      ))}
      {!rows.length && <span className="small mut">No {label} yet.</span>}
    </div>
  );
}

// Owner's end-of-day summary, compared with the same day last week. Shareable on WhatsApp.
export function DaySummary() {
  const { store } = useSession();
  const [day, setDay] = useState(localDate());
  const [d, err] = useInsights(store.id, day, day);
  const [w] = useInsights(store.id, shift(day, -7), shift(day, -7));
  const [cash, setCash] = useState(null);
  useEffect(() => { supabase.rpc('cash_summary', { p_store: store.id, p_day: day }).then(({ data }) => setCash(data?.[0] || null)); }, [store.id, day]);
  if (err) return <><Back title="Day summary" /><p className="err">{err}</p></>;
  if (!d || !w) return <><Back title="Day summary" /><Loading /></>;
  const ch = pctChange(+d.sales, +w.sales);
  const busiest = [...d.by_hour].sort((a, b) => b.sales - a.sales)[0];
  const text = [
    `*${store.name}: ${dstr(day + 'T12:00:00')}*`,
    `Sales: ${inr(d.sales)} from ${d.bills} bills${ch != null ? ` (${ch >= 0 ? '+' : ''}${ch}% vs last ${DOW[new Date(day + 'T12:00:00').getDay() || 7]})` : ''}`,
    `Average bill: ${inr(d.avg)}`,
    +d.profit ? `Profit on items with cost price: ${inr(d.profit)}` : '',
    Object.entries(d.modes || {}).map(([k, v]) => `${k} ${inr(v)}`).join(' · '),
    +d.credit_given ? `Credit given: ${inr(d.credit_given)} · Collected: ${inr(d.credit_got)}` : '',
    +d.returns ? `Returns: ${inr(d.returns)}` : '',
    `Customers: ${d.customers} (${d.new_customers} new) · Walk-ins: ${d.walkins}`,
    d.top_products[0] ? `Top item: ${d.top_products[0].name} (${inr(d.top_products[0].value)})` : '',
    busiest ? `Busiest hour: ${hr(busiest.h)}` : '',
    cash ? `Cash in drawer should be: ${inr(cash.expected)}` : '',
    d.feedback?.count ? `Ratings: ${d.feedback.avg}★ from ${d.feedback.count}` : '',
  ].filter(Boolean).join('\n');
  return (
    <>
      <Back title="Day summary" />
      <label>Day<input type="date" value={day} max={localDate()} onChange={(e) => setDay(e.target.value || localDate())} /></label>
      <div className="kpis">
        <div className="kpi"><span className="small mut">Sales</span><b>{inr(d.sales)}</b>{ch != null && <span className="small" style={{ color: ch >= 0 ? 'var(--good)' : 'var(--warn)' }}>{ch >= 0 ? '▲' : '▼'} {Math.abs(ch)}% vs last week</span>}</div>
        <div className="kpi"><span className="small mut">Bills</span><b>{d.bills}</b></div>
        <div className="kpi"><span className="small mut">Average bill</span><b>{inr(d.avg)}</b></div>
        <div className="kpi"><span className="small mut">Profit (items with cost)</span><b>{inr(d.profit)}</b></div>
        <div className="kpi"><span className="small mut">New customers</span><b>{d.new_customers}</b></div>
        {cash && <div className="kpi"><span className="small mut">Cash should be</span><b>{inr(cash.expected)}</b></div>}
      </div>
      <section className="card"><h3>How customers paid</h3><Bars rows={Object.entries(d.modes || {}).map(([k, v]) => ({ k, sales: v }))} label="sales" /></section>
      <section className="card"><h3>Top items</h3>
        {d.top_products.slice(0, 5).map((p) => <div className="bx" key={p.name} style={{ color: 'var(--ink)', fontSize: 15 }}><span>{p.name} × {+p.qty}</span><b>{inr(p.value)}</b></div>)}
        {!d.top_products.length && <span className="small mut">No sales on this day.</span>}
      </section>
      <a className="wa" href={waLink(store.whatsapp || store.phone, text)} target="_blank" rel="noopener">Send this summary to my WhatsApp</a>
      <Link className="btn ghost" to="/insights">More insights</Link>
    </>
  );
}

// Sales insights for a period: trends, busy hours and days, best sellers, best customers.
export function Insights() {
  const { store } = useSession();
  const [lowM, setLowM] = useState(null);
  useEffect(() => {
    const min = +(store.settings?.min_margin_pct ?? 5);
    supabase.from('products').select('id,name,price,cost').eq('store_id', store.id).eq('active', true).not('cost', 'is', null).gt('price', 0).limit(5000)
      .then(({ data }) => setLowM((data || []).map((p) => ({ ...p, m: ((p.price - p.cost) / p.price) * 100 })).filter((p) => p.m < min).sort((a, b) => a.m - b.m)));
  }, [store.id]);
  const today = localDate();
  const ranges = [['7 days', shift(today, -6)], ['30 days', shift(today, -29)], ['90 days', shift(today, -89)], ['1 year', shift(today, -364)]];
  const [r, setR] = useState(1);
  const from = ranges[r][1];
  const len = Math.round((new Date(today) - new Date(from)) / 864e5) + 1;
  const [d, err] = useInsights(store.id, from, today);
  const [prev] = useInsights(store.id, shift(from, -len), shift(from, -1));
  if (err) return <><Back title="Insights" /><p className="err">{err}</p></>;
  return (
    <>
      <Back title="Insights" />
      <div className="seg">{ranges.map(([l], i) => <button key={l} className={r === i ? 'on' : ''} onClick={() => setR(i)}>{l}</button>)}</div>
      {!d ? <Loading /> : <>
        <div className="kpis">
          <div className="kpi"><span className="small mut">Sales</span><b>{inr(d.sales)}</b>{prev && pctChange(+d.sales, +prev.sales) != null && <span className="small mut">{pctChange(+d.sales, +prev.sales) >= 0 ? '▲' : '▼'} {Math.abs(pctChange(+d.sales, +prev.sales))}% vs before</span>}</div>
          <div className="kpi"><span className="small mut">Bills</span><b>{d.bills}</b></div>
          <div className="kpi"><span className="small mut">Average bill</span><b>{inr(d.avg)}</b></div>
          <div className="kpi"><span className="small mut">Profit (items with cost)</span><b>{inr(d.profit)}</b></div>
          <div className="kpi"><span className="small mut">Discounts given</span><b>{inr(d.discount)}</b></div>
          <div className="kpi"><span className="small mut">Returns</span><b>{inr(d.returns)}</b></div>
          <div className="kpi"><span className="small mut">Customers · new</span><b>{d.customers} · {d.new_customers}</b></div>
          {d.feedback?.count > 0 && <div className="kpi"><span className="small mut">Ratings</span><b>{d.feedback.avg}★ ({d.feedback.count})</b></div>}
        </div>
        {+d.lapsed > 0 && <Link className="card" to="/offers" style={{ textDecoration: 'none', color: 'inherit', borderColor: 'var(--acc)' }}>
          <b style={{ color: 'var(--acc)' }}>{d.lapsed} customers haven't come back in 2 months</b>
          <span className="small mut">Send them a “we miss you” offer to win them back.</span>
        </Link>}
        {lowM?.length > 0 && <section className="card" style={{ borderColor: 'var(--warn)' }}><h3>Low or no profit</h3>
          <span className="small mut">Cost is close to or above the selling price. Raise the price, or buy cheaper.</span>
          {lowM.slice(0, 20).map((p) => <div className="bx" key={p.id} style={{ color: 'var(--ink)', fontSize: 15 }}><span>{p.name} · cost {inr(p.cost)}, sells {inr(p.price)}</span><b style={{ color: p.m < 0 ? 'var(--acc)' : 'var(--warn)' }}>{p.m.toFixed(1)}%</b></div>)}
        </section>}
        <section className="card"><h3>Busiest days</h3><Bars rows={d.by_dow.map((x) => ({ k: DOW[x.dow], sales: x.sales }))} label="sales" /></section>
        <section className="card"><h3>Busiest hours</h3><Bars rows={d.by_hour.map((x) => ({ k: hr(x.h), sales: x.sales }))} label="sales" />
          <span className="small mut">Plan staff and stock for your busy hours.</span></section>
        <section className="card"><h3>Best sellers</h3>
          {d.top_products.map((p) => <div className="bx" key={p.name} style={{ color: 'var(--ink)', fontSize: 15 }}><span>{p.name} × {+p.qty}{p.profit != null ? <span className="small mut"> · profit {inr(p.profit)}</span> : ''}</span><b>{inr(p.value)}</b></div>)}
          {!d.top_products.length && <span className="small mut">No sales yet.</span>}
        </section>
        {d.slow.length > 0 && <section className="card"><h3>Not selling</h3>
          <span className="small mut">In stock, but no sales in this period. Try an offer, or order less next time.</span>
          {d.slow.map((p) => <div className="bx" key={p.name} style={{ color: 'var(--ink)', fontSize: 15 }}><span>{p.name} · {+p.stock} in stock</span><b>{inr(p.value)}</b></div>)}
        </section>}
        <section className="card"><h3>Best customers</h3>
          {d.top_customers.map((c) => <Link key={c.id} to={`/customers/${c.id}`} className="bx" style={{ color: 'var(--ink)', fontSize: 15, textDecoration: 'none' }}><span>{c.name} · {c.bills} bills</span><b>{inr(c.value)}</b></Link>)}
          {!d.top_customers.length && <span className="small mut">Add customers' mobile numbers on bills to see this.</span>}
        </section>
        <section className="card"><h3>Staff</h3>
          {d.staff.map((s) => <div className="bx" key={s.name} style={{ color: 'var(--ink)', fontSize: 15 }}><span>{s.name} · {s.bills} bills</span><b>{inr(s.value)}</b></div>)}
        </section>
        <section className="card"><h3>Sales by day</h3><Bars rows={d.by_day.slice(-31).map((x) => ({ k: x.d.slice(5).split('-').reverse().join('/'), sales: x.sales }))} label="sales" /></section>
      </>}
    </>
  );
}
