import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, localDate } from '../lib/format.js';
import { readAny, parseDay } from '../lib/importers.js';
import { fetchAll } from '../lib/data.js';
import { Back } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

export default function UpiMatch() { return <><Back title="Match UPI with bank" /><Locked id="upi_match"><MatchInner /></Locked></>; }

const money = (v) => { const x = parseFloat(String(v ?? '').replace(/[₹,\s]|cr|dr|inr/gi, '')); return isNaN(x) ? 0 : x; };
const day = (v) => { const p = parseDay(v); return p ? `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` : null; };
const gap = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;

// Read a bank or UPI app statement and tick off the UPI money the shop should have got.
function MatchInner() {
  const { store } = useSession();
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);

  async function pick(e) {
    const f = e.target.files?.[0]; if (!f) return;
    setBusy(true); setRes(null);
    try {
      const rows = await readAny(f);
      const hi = rows.findIndex((r) => r.some((c) => /date/i.test(String(c))) && r.some((c) => /amount|credit|deposit/i.test(String(c))));
      if (hi < 0) throw new Error('Couldn\'t find the Date and Amount/Credit columns. Download the statement as Excel or CSV from your bank.');
      const h = rows[hi].map((c) => String(c).toLowerCase());
      const ci = (re) => h.findIndex((x) => re.test(x));
      const di = ci(/date/), cr = ci(/credit|deposit|cr amount|money in/), am = ci(/^amount|amount \(|txn amount|transaction amount/), ty = ci(/cr\/dr|dr\/cr|type/), ds = ci(/narration|description|particular|remark|details/);
      const credits = rows.slice(hi + 1).map((r) => {
        let amt = cr >= 0 ? money(r[cr]) : am >= 0 ? money(r[am]) : 0;
        if (cr < 0 && ty >= 0 && /dr|debit/i.test(String(r[ty]))) amt = 0;
        return { date: day(r[di]), amount: Math.round(amt * 100) / 100, text: ds >= 0 ? String(r[ds]).slice(0, 80) : '' };
      }).filter((x) => x.date && x.amount > 0);
      if (!credits.length) throw new Error('No money-in rows found in this file.');
      const from = credits.reduce((a, x) => (x.date < a ? x.date : a), credits[0].date), to = credits.reduce((a, x) => (x.date > a ? x.date : a), credits[0].date);
      const s0 = new Date(from + 'T00:00:00'); s0.setDate(s0.getDate() - 1);
      const s1 = new Date(to + 'T23:59:59');
      const sel = 'id,bill_no,total,advance,payment_mode,split,paid_at,paid_via,created_at,customer:customers!bills_customer_id_fkey(name)';
      const [sales, paid] = await Promise.all([
        fetchAll(() => supabase.from('bills').select(sel).eq('store_id', store.id).is('cancelled_at', null).in('payment_mode', ['UPI', 'Split']).gte('created_at', s0.toISOString()).lte('created_at', s1.toISOString()).order('created_at')),
        fetchAll(() => supabase.from('bills').select(sel).eq('store_id', store.id).is('cancelled_at', null).eq('payment_mode', 'Credit').eq('paid_via', 'UPI').gte('paid_at', s0.toISOString()).lte('paid_at', s1.toISOString()).order('paid_at')),
      ]);
      const want = [
        ...sales.map((b) => ({ b, amount: b.payment_mode === 'Split' ? +(b.split?.UPI || 0) : +b.total - +b.advance, date: localDate(b.created_at), what: `Bill #${b.bill_no}` })),
        ...paid.map((b) => ({ b, amount: +b.total - +b.advance, date: localDate(b.paid_at), what: `Credit paid, bill #${b.bill_no}` })),
      ].filter((x) => x.amount > 0 && x.date >= from && x.date <= to);
      const used = new Set(), matched = [], missing = [];
      for (const w of want.sort((a, b) => a.date.localeCompare(b.date))) {
        let best = -1;
        credits.forEach((c, i) => { if (!used.has(i) && Math.abs(c.amount - w.amount) < 0.01 && gap(c.date, w.date) <= 1 && (best < 0 || gap(c.date, w.date) < gap(credits[best].date, w.date))) best = i; });
        if (best >= 0) { used.add(best); matched.push({ ...w, c: credits[best] }); } else missing.push(w);
      }
      setRes({ from, to, matched, missing, extra: credits.filter((_, i) => !used.has(i)), total: credits.length });
    } catch (x) { toast(x.message); }
    setBusy(false);
  }
  return (
    <>
      <div className="card">
        <p className="mut" style={{ margin: 0 }}>Download your bank or UPI business app statement as Excel or CSV, and pick it here. TillTalk matches each UPI bill and UPI credit payment with money that came in, by amount and date.</p>
        <label className="btn" style={{ cursor: 'pointer' }}>{busy ? 'Checking…' : 'Choose statement'}<input type="file" accept=".xlsx,.csv,text/csv" onChange={pick} style={{ display: 'none' }} disabled={busy} /></label>
        <span className="small mut">The file stays on this phone; only your own bills are read from TillTalk.</span>
      </div>
      {res && <>
        <div className="kpis">
          <div className="kpi"><span className="small mut">Matched</span><b style={{ color: 'var(--good)' }}>{res.matched.length}</b></div>
          <div className="kpi hot"><span className="small mut">Not found in bank</span><b>{res.missing.length}</b><span className="small mut">{inr(res.missing.reduce((a, x) => a + x.amount, 0))}</span></div>
          <div className="kpi"><span className="small mut">Other money in</span><b>{res.extra.length}</b></div>
        </div>
        <p className="small mut" style={{ margin: 0 }}>Statement from {dstr(res.from + 'T12:00')} to {dstr(res.to + 'T12:00')}.</p>
        {res.missing.length > 0 && <section className="card" style={{ borderColor: 'var(--acc)' }}>
          <h3>UPI bills with no money in the bank</h3>
          <span className="small mut">Check these: the customer may have shown a fake or failed payment screen.</span>
          {res.missing.map((x, k) => <Link key={k} className="bx" to={`/bill/${x.b.id}`} style={{ color: 'var(--ink)', textDecoration: 'none' }}><span>{x.what} · {dstr(x.date + 'T12:00')}{x.b.customer ? ` · ${x.b.customer.name}` : ''}</span><b>{inr(x.amount)}</b></Link>)}
        </section>}
        {res.extra.length > 0 && <section className="card">
          <h3>Money in without a matching bill</h3>
          <span className="small mut">Payments for bills marked cash, advances, or other income.</span>
          {res.extra.slice(0, 100).map((c, k) => <div key={k} className="bx" style={{ color: 'var(--ink)' }}><span>{dstr(c.date + 'T12:00')}{c.text ? ` · ${c.text}` : ''}</span><b>{inr(c.amount)}</b></div>)}
        </section>}
        {res.matched.length > 0 && <details className="card"><summary>Matched ({res.matched.length})</summary>
          {res.matched.map((x, k) => <div key={k} className="bx small"><span>{x.what} · {dstr(x.date + 'T12:00')}</span><span>{inr(x.amount)} ✓</span></div>)}
        </details>}
      </>}
    </>
  );
}
