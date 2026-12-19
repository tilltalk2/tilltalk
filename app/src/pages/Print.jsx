import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, dstr, tstr } from '../lib/format.js';
import { inWords, fmtQty } from '../lib/pickers.jsx';
import { modeText, jobAdv } from './BillView.jsx';

const m2 = (x) => (Math.round(+x * 100) / 100).toFixed(2);

// Splits GST-inclusive amounts into taxable value and tax, by rate.
function gstRows(lines, inter) {
  const by = {};
  for (const l of lines) {
    const r = +l.gst_rate, v = +l.val;
    by[r] = by[r] || { rate: r, taxable: 0, tax: 0 };
    by[r].taxable += (v * 100) / (100 + r);
    by[r].tax += (v * r) / (100 + r);
  }
  return Object.values(by).filter((x) => x.rate > 0 || x.taxable).sort((a, b) => a.rate - b.rate).map((x) => ({ ...x, inter }));
}

const CSS = {
  receipt: (w) => `
    @page { size: ${w}mm auto; margin: 2mm; }
    body { background: #fff !important; }
    .pp { width: ${w - 6}mm; margin: 0 auto; font: ${w === 58 ? 11 : 12.5}px/1.35 'Courier New', monospace; color: #000; }
    .pp h1 { font-size: 1.35em; margin: 2px 0; text-align: center; }
    .pp .c { text-align: center; } .pp .r { display: flex; justify-content: space-between; gap: 6px; }
    .pp hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; }
    .pp img.logo { display: block; max-width: 60%; max-height: 22mm; margin: 0 auto 3px; filter: grayscale(1); }
    .pp .b { font-weight: 700; } .pp .big { font-size: 1.3em; font-weight: 700; }
    .pp .dup { border: 1px solid #000; text-align: center; font-weight: 700; margin-bottom: 4px; }
    .pp table { width: 100%; border-collapse: collapse; } .pp td { vertical-align: top; padding: 1px 0; }
    .pp td.n { text-align: right; white-space: nowrap; }`,
  a4: `
    @page { size: A4; margin: 12mm; }
    body { background: #fff !important; }
    .pp { max-width: 186mm; margin: 0 auto; font: 12px/1.4 Arial, Helvetica, sans-serif; color: #000; }
    .pp .hd { display: flex; gap: 14px; align-items: flex-start; border-bottom: 2px solid #000; padding-bottom: 8px; }
    .pp .hd img { max-height: 24mm; max-width: 40mm; }
    .pp h1 { font-size: 20px; margin: 0; } .pp h2 { font-size: 15px; text-align: center; margin: 8px 0; letter-spacing: 2px; }
    .pp .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 6px 0; }
    .pp .box { border: 1px solid #000; padding: 6px 8px; }
    .pp table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    .pp th, .pp td { border: 1px solid #000; padding: 4px 5px; text-align: left; vertical-align: top; }
    .pp th { background: #eee; font-weight: 700; } .pp td.n, .pp th.n { text-align: right; white-space: nowrap; }
    .pp .tot td { font-weight: 700; } .pp .mut { color: #333; } .pp .dup { float: right; border: 1px solid #000; padding: 2px 6px; font-weight: 700; }
    .pp .sign { margin-top: 36px; display: flex; justify-content: space-between; }`,
  bar: `@media print { .noprint { display: none !important; } } .noprint { position: sticky; top: 0; background: #f4f4f4; padding: 8px; display: flex; gap: 8px; justify-content: center; margin-bottom: 10px; }
    .noprint button { font: 15px Arial; padding: 8px 14px; border-radius: 8px; border: 1px solid #888; background: #fff; color: #000; }
    html, body, #root { background: #fff !important; color: #000 !important; }`,
};

function Shell({ css, children, ready }) {
  const nav = useNavigate();
  useEffect(() => {
    if (!ready) return;
    const imgs = [...document.querySelectorAll('.pp img')];
    Promise.all(imgs.map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))).then(() => setTimeout(() => window.print(), 250));
  }, [ready]);
  return (
    <>
      <style>{CSS.bar + css}</style>
      <div className="noprint"><button onClick={() => window.print()}>Print</button><button onClick={() => nav(-1)}>Back</button></div>
      <div className="pp">{children}</div>
    </>
  );
}

function StoreHead({ store, a4 }) {
  const st = store.settings || {};
  if (a4) return (
    <div className="hd">
      {st.logo && <img src={st.logo} alt="" />}
      <div style={{ flex: 1 }}>
        <h1>{store.name}</h1>
        {st.address && <div style={{ whiteSpace: 'pre-line' }}>{st.address}</div>}
        <div>{[store.city, store.whatsapp || store.phone].filter(Boolean).join(' · ')}</div>
        {store.gstin && <div><b>GSTIN:</b> {store.gstin}</div>}
      </div>
    </div>
  );
  return (
    <>
      {st.logo && <img className="logo" src={st.logo} alt="" />}
      <h1>{store.name}</h1>
      {st.address && <div className="c" style={{ whiteSpace: 'pre-line' }}>{st.address}</div>}
      <div className="c">{[store.city, store.whatsapp || store.phone].filter(Boolean).join(' · ')}</div>
      {store.gstin && <div className="c">GSTIN {store.gstin}</div>}
    </>
  );
}

// /print/bill/:id?f=r58|r80|a4[&dup=1]  and  /print/return/:id
export function PrintDoc() {
  const { kind, id } = useParams();
  const [qs] = useSearchParams();
  const { store } = useSession();
  const [d, setD] = useState(null);
  const f = qs.get('f') || 'r' + (store.settings?.printer || '80');
  const dup = qs.get('dup') === '1';

  useEffect(() => {
    if (kind === 'bill') {
      supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(name,phone,gstin)').eq('id', id).single()
        .then(({ data }) => setD(data ? { bill: data } : false));
    } else if (kind === 'return') {
      supabase.from('returns').select('*, return_items(*), bill:bills(bill_no,created_at,customer:customers!bills_customer_id_fkey(name,phone,gstin))').eq('id', id).single()
        .then(({ data }) => setD(data ? { ret: data } : false));
    }
  }, [kind, id]);

  if (d === null) return <p style={{ padding: 20 }}>Loading…</p>;
  if (d === false) return <p style={{ padding: 20 }}>Not found.</p>;

  const st = store.settings || {};
  const b = d.bill, r = d.ret;
  const cust = b ? b.customer : r.bill?.customer;
  const sc = (store.gstin || '').slice(0, 2), cc = (cust?.gstin || '').slice(0, 2);
  const inter = !!(sc && cc && sc !== cc);
  const fct = b && +b.subtotal > 0 ? +b.total / +b.subtotal : 1;
  const lines = b
    ? b.bill_items.map((i) => ({ name: i.name + (i.serial ? ` (SN ${i.serial})` : '') + (i.warranty_months ? ` · ${i.warranty_months}m warranty` : ''), hsn: i.hsn, qty: +i.qty, price: +i.price, gst_rate: +i.gst_rate, val: +i.price * +i.qty * fct, gross: +i.price * +i.qty }))
    : r.return_items.map((i) => ({ name: i.name, hsn: i.hsn, qty: +i.qty, price: +i.amount / +i.qty, gst_rate: +i.gst_rate, val: +i.amount, gross: +i.amount }));
  const rows = gstRows(lines, inter);
  const total = b ? +b.total : +r.amount;
  const no = b ? `${b.bill_no}` : `CN-${r.return_no}`;
  const when = b ? b.created_at : r.created_at;
  const title = b ? (store.gstin ? 'TAX INVOICE' : 'BILL') : 'CREDIT NOTE';

  if (f === 'a4') return (
    <Shell css={CSS.a4} ready>
      <StoreHead store={store} a4 />
      {dup && <span className="dup">DUPLICATE</span>}
      <h2>{title}</h2>
      <div className="two">
        <div className="box">
          <div><b>{b ? 'Invoice no' : 'Credit note no'}:</b> {no}</div>
          <div><b>Date:</b> {dstr(when)}, {tstr(when)}</div>
          {r && <div><b>Against bill:</b> #{r.bill?.bill_no} of {dstr(r.bill?.created_at)}</div>}
          {b && b.cancelled_at && <div><b>CANCELLED</b> on {dstr(b.cancelled_at)}</div>}
        </div>
        <div className="box">
          <div><b>Bill to:</b> {cust?.name || 'Walk-in customer'}</div>
          {cust?.phone && <div>Mobile: {cust.phone}</div>}
          {cust?.gstin && <div>GSTIN: {cust.gstin}</div>}
          {cc && <div>Place of supply: state code {cc}</div>}
        </div>
      </div>
      <table>
        <thead><tr><th>#</th><th>Item</th><th>HSN</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Taxable</th><th className="n">GST</th>
          {inter ? <th className="n">IGST</th> : <><th className="n">CGST</th><th className="n">SGST</th></>}<th className="n">Amount</th></tr></thead>
        <tbody>
          {lines.map((l, k) => {
            const tx = (l.val * 100) / (100 + l.gst_rate), tax = l.val - tx;
            return <tr key={k}><td>{k + 1}</td><td>{l.name}</td><td>{l.hsn || ''}</td><td className="n">{fmtQty(l.qty)}</td><td className="n">{m2(tx / l.qty)}</td><td className="n">{m2(tx)}</td><td className="n">{l.gst_rate}%</td>
              {inter ? <td className="n">{m2(tax)}</td> : <><td className="n">{m2(tax / 2)}</td><td className="n">{m2(tax / 2)}</td></>}<td className="n">{m2(l.val)}</td></tr>;
          })}
          <tr className="tot"><td colSpan={5}>Total</td><td className="n">{m2(rows.reduce((a, x) => a + x.taxable, 0))}</td><td />
            {inter ? <td className="n">{m2(rows.reduce((a, x) => a + x.tax, 0))}</td> : <><td className="n">{m2(rows.reduce((a, x) => a + x.tax, 0) / 2)}</td><td className="n">{m2(rows.reduce((a, x) => a + x.tax, 0) / 2)}</td></>}
            <td className="n">{m2(total)}</td></tr>
        </tbody>
      </table>
      {b && +b.discount > 0 && <p className="mut">Includes a discount of {inr(b.discount)}, spread across the items above.</p>}
      <div className="two">
        <div><b>Amount in words:</b> {inWords(total)}</div>
        <div className="box">
          <div className="r" style={{ display: 'flex', justifyContent: 'space-between' }}><span>{b ? 'Invoice total' : 'Credit amount'}</span><b>{inr(total)}</b></div>
          {b && jobAdv(b) > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Advance paid</span><span>{inr(jobAdv(b))}</span></div>}
          {b && +b.wallet_used > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>From wallet</span><span>{inr(b.wallet_used)}</span></div>}
          {b && +b.voucher_used > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Gift voucher</span><span>{inr(b.voucher_used)}</span></div>}
          {b && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{b.payment_mode === 'Credit' ? (b.paid_at ? 'Paid later' : 'Balance due') : 'Paid'} ({modeText(b)})</span><b>{inr(b.total - b.advance)}</b></div>}
          {r && <div>Given back by: {r.refund_via === 'Wallet' ? 'store credit' : r.refund_via === 'Dues' ? 'reduced dues' : r.refund_via}</div>}
        </div>
      </div>
      {r?.reason && <p><b>Reason:</b> {r.reason}</p>}
      {st.bill_terms && <p style={{ whiteSpace: 'pre-line' }}><b>Terms:</b> {st.bill_terms}</p>}
      <div className="sign"><span>Customer signature</span><span>For {store.name}<br /><br />Authorised signatory</span></div>
    </Shell>
  );

  const w = f === 'r58' ? 58 : 80;
  return (
    <Shell css={CSS.receipt(w)} ready>
      {dup && <div className="dup">DUPLICATE COPY</div>}
      <StoreHead store={store} />
      <hr />
      <div className="c b">{title}</div>
      <div className="r"><span>{b ? 'Bill' : 'Note'} #{no}</span><span>{dstr(when)} {tstr(when)}</span></div>
      {r && <div>Against bill #{r.bill?.bill_no}</div>}
      {cust && <div>{cust.name}{cust.phone ? ' · ' + cust.phone : ''}</div>}
      {cust?.gstin && <div>GSTIN {cust.gstin}</div>}
      <hr />
      <table><tbody>
        {lines.map((l, k) => (
          <tr key={k}><td>{l.name}<br />{fmtQty(l.qty)} × {m2(l.price)}</td><td className="n">{m2(l.gross)}</td></tr>
        ))}
      </tbody></table>
      <hr />
      {b && +b.discount > 0 && <div className="r"><span>Discount</span><span>−{m2(b.discount)}</span></div>}
      <div className="r big"><span>{b ? 'TOTAL' : 'CREDIT'}</span><span>{inr(total)}</span></div>
      {b && jobAdv(b) > 0 && <div className="r"><span>Advance paid</span><span>{m2(jobAdv(b))}</span></div>}
      {b && +b.wallet_used > 0 && <div className="r"><span>From wallet</span><span>{m2(b.wallet_used)}</span></div>}
      {b && +b.voucher_used > 0 && <div className="r"><span>Gift voucher</span><span>{m2(b.voucher_used)}</span></div>}
      {b && <div className="r"><span>{b.payment_mode === 'Credit' ? (b.paid_at ? 'Paid' : 'Due') : 'Paid'}: {modeText(b)}</span><span>{m2(b.total - b.advance)}</span></div>}
      {r && <div>Given back: {r.refund_via === 'Wallet' ? 'store credit' : r.refund_via === 'Dues' ? 'off dues' : r.refund_via}</div>}
      {rows.some((x) => x.rate > 0) && <>
        <hr />
        <table><tbody>
          <tr><td>GST%</td><td className="n">Taxable</td>{inter ? <td className="n">IGST</td> : <><td className="n">CGST</td><td className="n">SGST</td></>}</tr>
          {rows.map((x) => <tr key={x.rate}><td>{x.rate}%</td><td className="n">{m2(x.taxable)}</td>{inter ? <td className="n">{m2(x.tax)}</td> : <><td className="n">{m2(x.tax / 2)}</td><td className="n">{m2(x.tax / 2)}</td></>}</tr>)}
        </tbody></table>
      </>}
      <hr />
      {st.bill_terms && <div className="c" style={{ whiteSpace: 'pre-line' }}>{st.bill_terms}</div>}
      <div className="c">Thank you! Visit again.</div>
      <div style={{ height: 8 }} />
    </Shell>
  );
}

// /print/kot/:id — kitchen ticket for the items not yet sent
export function PrintKot() {
  const { id } = useParams();
  const [qs] = useSearchParams();
  const { store } = useSession();
  const [t, setT] = useState(null);
  useEffect(() => { supabase.from('tabs').select('*').eq('id', id).maybeSingle().then(({ data }) => setT(data || false)); }, [id]);
  if (t === null) return <p style={{ padding: 20 }}>Loading…</p>;
  if (t === false) return <p style={{ padding: 20 }}>Not found.</p>;
  const all = qs.get('all') === '1';
  let items;
  try { items = JSON.parse(decodeURIComponent(qs.get('items') || '')); } catch { items = null; }
  items = items || (t.items || []).map((i) => ({ name: i.name, qty: i.qty }));
  const w = +(store.settings?.printer || 80);
  return (
    <Shell css={CSS.receipt(w)} ready>
      <h1>KOT · {t.label}</h1>
      <div className="c">{dstr(new Date())} {tstr(new Date())}{all ? ' · full order' : ''}</div>
      <hr />
      <table><tbody>{items.map((i, k) => <tr key={k}><td className="big">{i.name}</td><td className="n big">× {fmtQty(i.qty)}</td></tr>)}</tbody></table>
      {t.note && <><hr /><div>Note: {t.note}</div></>}
      <hr />
    </Shell>
  );
}

// /print/khata/:id — a customer's credit account statement, to print or send.
export function PrintKhata() {
  const { id } = useParams();
  const { store } = useSession();
  const [d, setD] = useState(null);
  useEffect(() => {
    Promise.all([
      supabase.from('customers').select('*').eq('id', id).maybeSingle(),
      supabase.from('bills').select('id,bill_no,total,advance,due_cut,paid_at,paid_via,created_at').eq('customer_id', id).eq('payment_mode', 'Credit').is('cancelled_at', null).order('created_at').limit(500),
      supabase.from('returns').select('bill_id,return_no,amount,created_at').eq('customer_id', id).eq('refund_via', 'Dues'),
    ]).then(([{ data: c }, { data: bills }, { data: rets }]) => setD(c ? { c, bills: bills || [], rets: rets || [] } : false));
  }, [id]);
  if (d === null) return <p style={{ padding: 20 }}>Loading…</p>;
  if (d === false) return <p style={{ padding: 20 }}>Not found.</p>;
  const ev = [];
  for (const b of d.bills) {
    ev.push({ at: b.created_at, what: `Bill #${b.bill_no}`, dr: +b.total - (+b.advance - +b.due_cut) });
    if (b.paid_at) ev.push({ at: b.paid_at, what: `Paid for bill #${b.bill_no}${b.paid_via ? ' (' + b.paid_via + ')' : ''}`, cr: +b.total - +b.advance });
  }
  for (const r of d.rets) ev.push({ at: r.created_at, what: `Return #${r.return_no} (goods taken back)`, cr: +r.amount });
  ev.sort((a, b) => new Date(a.at) - new Date(b.at));
  let bal = 0;
  const rows = ev.map((e) => { bal += (e.dr || 0) - (e.cr || 0); return { ...e, bal }; });
  const text = `*${store.name}*\nAccount statement for ${d.c.name}\n\n${rows.slice(-15).map((r) => `${dstr(r.at)} · ${r.what}: ${r.dr ? inr(r.dr) : '−' + inr(r.cr)}`).join('\n')}\n\n*Balance due: ${inr(bal)}*${+d.c.wallet > 0 ? `\nWallet balance: ${inr(d.c.wallet)}` : ''}\n\nThank you!`;
  return (
    <Shell css={CSS.a4} ready={false}>
      <StoreHead store={store} a4 />
      <h2>ACCOUNT STATEMENT</h2>
      <div className="two">
        <div className="box"><b>{d.c.name}</b><br />Mobile: {d.c.phone}{d.c.gstin ? <><br />GSTIN: {d.c.gstin}</> : null}</div>
        <div className="box">Date: {dstr(new Date())}<br /><b>Balance due: {inr(bal)}</b>{+d.c.wallet > 0 && <><br />Wallet balance: {inr(d.c.wallet)}</>}</div>
      </div>
      <table>
        <thead><tr><th>Date</th><th>Details</th><th className="n">Bill amount</th><th className="n">Paid / returned</th><th className="n">Balance</th></tr></thead>
        <tbody>
          {rows.map((r, k) => <tr key={k}><td>{dstr(r.at)}</td><td>{r.what}</td><td className="n">{r.dr ? m2(r.dr) : ''}</td><td className="n">{r.cr ? m2(r.cr) : ''}</td><td className="n">{m2(r.bal)}</td></tr>)}
          {!rows.length && <tr><td colSpan={5}>No credit bills.</td></tr>}
        </tbody>
      </table>
      <div className="noprint" style={{ position: 'static', marginTop: 12 }}>
        <a href={`https://wa.me/${String(d.c.phone).length === 10 ? '91' + d.c.phone : d.c.phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener"><button>Send on WhatsApp</button></a>
      </div>
    </Shell>
  );
}
