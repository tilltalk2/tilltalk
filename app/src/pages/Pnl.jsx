import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, localDate, MONTHS } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

export default function Pnl() { return <><Back title="Profit and loss" /><Locked id="pnl"><PnlInner /></Locked></>; }

const r2 = (x) => (Math.round(+x * 100) / 100).toFixed(2);
function monthsBack(n) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (n - 1)); return localDate(d); }

// Month-by-month profit after cost of goods, expenses and salaries; GST to pay.
function PnlInner() {
  const { store } = useSession();
  const [n, setN] = useState(6);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => {
    setRows(null);
    supabase.rpc('pnl', { p_store: store.id, p_from: monthsBack(n), p_months: n }).then(({ data, error }) => { if (error) setErr(friendly(error)); else setRows(data || []); });
  }, [store.id, n]);
  if (err) return <p className="err">{err}</p>;
  if (!rows) return <Loading />;
  const calc = rows.map((m) => {
    const exp = Object.values(m.expenses || {}).reduce((a, x) => a + +x, 0);
    const net = +m.sales - +m.returns, gross = net - +m.cogs;
    return { ...m, exp, net, gross, profit: gross - exp, gst: +m.gst_out - +m.gst_in, label: `${MONTHS[+m.month.slice(5, 7) - 1]} ${m.month.slice(0, 4)}` };
  }).reverse();
  const mx = Math.max(1, ...calc.map((m) => Math.abs(m.profit)), ...calc.map((m) => m.net));
  function csv() {
    const head = ['Month', 'Sales', 'Returns', 'Net sales', 'Cost of goods', 'Gross profit', 'Expenses', 'Net profit', 'GST collected', 'GST on purchases', 'GST to pay (estimate)'];
    const body = calc.map((m) => [m.label, r2(m.sales), r2(m.returns), r2(m.net), r2(m.cogs), r2(m.gross), r2(m.exp), r2(m.profit), r2(m.gst_out), r2(m.gst_in), r2(m.gst)]);
    const url = URL.createObjectURL(new Blob(['\uFEFF' + [head, ...body].map((r) => r.join(',')).join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `Profit and loss ${store.name.replace(/[^A-Za-z0-9 ]+/g, '')}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }
  const noCost = calc.reduce((a, m) => a + +m.no_cost_items, 0);
  return (
    <>
      <div className="seg">{[3, 6, 12].map((k) => <button key={k} className={n === k ? 'on' : ''} onClick={() => setN(k)}>{k} months</button>)}</div>
      {calc.map((m) => (
        <section className="card" key={m.month}>
          <div className="row" style={{ alignItems: 'baseline' }}><h3 style={{ flex: 1 }}>{m.label}</h3><b style={{ fontSize: 22, color: m.profit < 0 ? 'var(--acc)' : 'var(--good)' }}>{inr(m.profit)}</b></div>
          <div style={{ height: 10, background: 'var(--deep)', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: `${(Math.abs(m.profit) / mx) * 100}%`, height: '100%', background: m.profit < 0 ? 'var(--acc)' : 'var(--good)' }} /></div>
          <div className="bx" style={{ color: 'var(--ink)' }}><span>Sales ({m.bills} bills)</span><b>{inr(m.sales)}</b></div>
          {+m.returns > 0 && <div className="bx" style={{ color: 'var(--ink)' }}><span>− Returns</span><b>{inr(m.returns)}</b></div>}
          <div className="bx" style={{ color: 'var(--ink)' }}><span>− Cost of goods sold</span><b>{inr(m.cogs)}</b></div>
          <div className="bx" style={{ color: 'var(--ink)' }}><span>= Gross profit</span><b>{inr(m.gross)}</b></div>
          <button className="bx" onClick={() => setOpen(open === m.month ? null : m.month)} style={{ color: 'var(--ink)', background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }}><span>− Expenses and salaries {open === m.month ? '▾' : '▸'}</span><b>{inr(m.exp)}</b></button>
          {open === m.month && Object.entries(m.expenses || {}).map(([k, v]) => <div className="bx small" key={k} style={{ paddingLeft: 12 }}><span>{k}</span><span>{inr(v)}</span></div>)}
          <div className="bx small"><span>GST collected {inr(m.gst_out)} − GST on purchases {inr(m.gst_in)}</span><span>GST to pay about {inr(Math.max(0, m.gst))}</span></div>
        </section>
      ))}
      {noCost > 0 && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{noCost} items sold had no cost price, so profit shows higher than it really is. Add cost prices in Settings → Products, or record purchases in Stock.</p>}
      <p className="small mut" style={{ margin: 0 }}>Sales include GST. Stock purchases aren't counted as expenses (their cost is counted when the goods sell), and cash the owner took isn't an expense. GST to pay is an estimate: your accountant files the exact figure.</p>
      <button className="btn ghost" onClick={csv}>Download for my accountant (CSV)</button>
    </>
  );
}
