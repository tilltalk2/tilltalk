import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, localDate } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r2 = (x) => (Math.round(+x * 100) / 100).toFixed(2);

function monthRange(offset) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset);
  const from = localDate(d);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const today = localDate();
  return { from, to: localDate(end) > today ? today : localDate(end), label: `${MON[d.getMonth()]} ${d.getFullYear()}` };
}

function download(name, rows) {
  // A cell starting with = + - @ could run as a formula in Excel: make it plain text.
  const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? "'" + v : v);
  const csv = rows.map((r) => r.map((c) => { const s = String(safe(c) ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function GstReport() {
  const { store } = useSession();
  const presets = [monthRange(-1), monthRange(0)];
  const [range, setRange] = useState(presets[0]);
  const [g, setG] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setG(null); setErr('');
    let live = true;
    supabase.rpc('gst_report', { p_store: store.id, p_from: range.from, p_to: range.to }).then(({ data, error }) => {
      if (!live) return;   // an older request finishing late
      if (error) setErr(friendly(error)); else setG(data);
    });
    return () => { live = false; };
  }, [range.from, range.to, store.id]);

  const sc = (store.gstin || '').slice(0, 2);
  const pos = STATES[sc] ? `${sc}-${STATES[sc]}` : '';
  const tag = `${store.name.replace(/[^A-Za-z0-9]+/g, '-')}_${range.from}_to_${range.to}`;
  const fmtD = (s) => { const [y, m, d] = s.split('-'); return `${d}-${MON[+m - 1]}-${y}`; };

  function dlB2CS() {
    download(`B2CS_${tag}.csv`, [['Type', 'Place Of Supply', 'Rate', 'Applicable % of Tax Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
      ...g.rates.filter((x) => +x.b2c_taxable > 0).map((x) => ['OE', pos, +x.rate, '', r2(x.b2c_taxable), '0.00', ''])]);
  }
  function dlB2B() {
    download(`B2B_${tag}.csv`, [['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', 'Applicable % of Tax Rate', 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount'],
      ...g.b2b.map((x) => [x.gstin, x.name, x.bill_no, fmtD(x.date), r2(x.invoice_value), pos, 'N', '', 'Regular B2B', '', +x.rate, r2(x.taxable), '0.00'])]);
  }
  function dlHSN() {
    download(`HSN_${tag}.csv`, [['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Rate', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount'],
      ...g.hsn.map((x) => [x.hsn || '', x.hsn ? '' : `No HSN set (e.g. ${x.name})`, 'OTH-OTHERS', +x.qty, r2(x.value), +x.rate, r2(x.taxable), '0.00', r2(x.tax / 2), r2(x.tax / 2), '0.00'])]);
  }
  async function dlRegister() {
    const { data } = await supabase.from('bills').select('bill_no,created_at,total,gst_total,discount,payment_mode,cancelled_at,customer:customers!bills_customer_id_fkey(name,phone,gstin)')
      .eq('store_id', store.id).gte('created_at', new Date(range.from + 'T00:00:00+05:30').toISOString()).lte('created_at', new Date(range.to + 'T23:59:59.999+05:30').toISOString())
      .order('bill_no').limit(20000);
    download(`Sales_register_${tag}.csv`, [['Bill no', 'Date', 'Customer', 'Mobile', 'Customer GSTIN', 'Bill value', 'Taxable value', 'CGST', 'SGST', 'Total GST', 'Discount', 'Payment', 'Status'],
      ...(data || []).map((b) => [b.bill_no, localDate(b.created_at), b.customer?.name || 'Walk-in', b.customer?.phone || '', b.customer?.gstin || '',
        r2(b.total), r2(b.total - b.gst_total), r2(b.gst_total / 2), r2(b.gst_total / 2), r2(b.gst_total), r2(b.discount), b.payment_mode, b.cancelled_at ? 'Cancelled' : ''])]);
  }

  const noHsn = g?.hsn.filter((x) => !x.hsn).reduce((a, x) => a + +x.value, 0) || 0;
  return (
    <>
      <Back title="GST report" />
      <div className="seg">
        {presets.map((p) => <button key={p.from} className={range.from === p.from && range.to === p.to ? 'on' : ''} onClick={() => setRange(p)}>{p.label}</button>)}
      </div>
      <div className="grid2">
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} max={localDate()} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
      </div>
      {err && <p className="err">{err}</p>}
      {!g && !err && <Loading />}
      {g && (
        <>
          <div className="kpis">
            <div className="kpi"><span>Sales incl. GST</span><b>{inr(g.value)}</b></div>
            <div className="kpi"><span>Taxable value</span><b>{inr(g.taxable)}</b></div>
            <div className="kpi"><span>GST collected</span><b>{inr(g.tax)}</b></div>
            <div className="kpi"><span>GST paid on purchases</span><b>{inr(g.purchases.gst)}</b></div>
          </div>
          <p className="small mut" style={{ margin: 0 }}>
            {g.bills} bills{g.bills ? ` (#${g.first_no} to #${g.last_no})` : ''}{g.cancelled ? `, plus ${g.cancelled} cancelled` : ''}. Split equally as CGST and SGST, for sales within your state.
            {' '}GST paid on purchases is from the {g.purchases.count} purchase{g.purchases.count === 1 ? '' : 's'} recorded in Stock; you can usually claim it back only if the supplier's bill has your GSTIN.
          </p>

          <section className="card">
            <h3>By GST rate</h3>
            <div className="scroll"><table className="t">
              <thead><tr><th>Rate</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>Total</th></tr></thead>
              <tbody>
                {g.rates.map((x) => <tr key={x.rate}><td>{+x.rate}%</td><td>{inr(x.taxable)}</td><td>{inr(x.tax / 2)}</td><td>{inr(x.tax / 2)}</td><td>{inr(x.value)}</td></tr>)}
                {!g.rates.length && <tr><td colSpan={5} className="mut">No sales in this period.</td></tr>}
              </tbody>
            </table></div>
          </section>

          <section className="card">
            <h3>By HSN code</h3>
            <div className="scroll"><table className="t">
              <thead><tr><th>HSN</th><th>Qty</th><th>Rate</th><th>Taxable</th><th>GST</th></tr></thead>
              <tbody>{g.hsn.map((x, i) => <tr key={i}><td>{x.hsn || <span className="mut">Not set</span>}</td><td>{+x.qty}</td><td>{+x.rate}%</td><td>{inr(x.taxable)}</td><td>{inr(x.tax)}</td></tr>)}</tbody>
            </table></div>
            {noHsn > 0 && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{inr(noHsn)} of sales have no HSN code. Add HSN codes to your products in Settings → Products (your accountant can tell you which).</p>}
          </section>

          {g.b2b.length > 0 && <section className="card">
            <h3>Bills to businesses (B2B)</h3>
            <div className="scroll"><table className="t">
              <thead><tr><th>Customer</th><th>Bill</th><th>Rate</th><th>Taxable</th></tr></thead>
              <tbody>{g.b2b.map((x, i) => <tr key={i}><td>{x.name}<div className="small mut">{x.gstin}</div></td><td>#{x.bill_no}</td><td>{+x.rate}%</td><td>{inr(x.taxable)}</td></tr>)}</tbody>
            </table></div>
          </section>}

          <section className="card">
            <h3>Download for your accountant</h3>
            <p className="small mut" style={{ margin: 0 }}>Spreadsheet (CSV) files laid out like the sheets of the GSTR-1 offline tool. {!pos && 'Add your GSTIN in Settings so the place of supply is filled in. '}Ask your accountant to check them before filing.</p>
            <div className="tools">
              <button className="btn ghost" onClick={dlB2CS} disabled={!g.rates.length}>Sales to consumers (B2CS)</button>
              <button className="btn ghost" onClick={dlHSN} disabled={!g.hsn.length}>HSN summary</button>
              <button className="btn ghost" onClick={dlB2B} disabled={!g.b2b.length}>Bills to businesses (B2B)</button>
              <button className="btn ghost" onClick={dlRegister} disabled={!g.bills && !g.cancelled}>All bills (sales register)</button>
            </div>
          </section>
          <p className="small mut" style={{ margin: 0 }}>A customer becomes a B2B customer when you add their GSTIN on their customer page.</p>
        </>
      )}
    </>
  );
}
