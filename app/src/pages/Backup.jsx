import { useState } from 'react';
import writeExcelFile from 'write-excel-file/universal-single-thread';
import { supabase } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { localDate } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
const cell = (v) => (v == null ? null : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && v.length < 15 ? +v : v);
// Text that starts like a formula is kept as text, so opening the file can't run anything.
const safe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v);
function sheet(name, rows, cols) {
  return { sheet: name, data: [cols.map((c) => ({ value: c, fontWeight: 'bold' })), ...rows.map((r) => cols.map((c) => ({ value: safe(cell(r[c])) })))] };
}
const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const amt = (n) => (Math.round(n * 100) / 100).toFixed(2);

// Owner: download everything as an Excel file, or sales as a Tally import file.
export default function Backup() { return <><Back title="Backup and Tally" /><Locked id="backup"><BackupInner /></Locked></>; }
function BackupInner() {
  const { store } = useSession();
  const [busy, setBusy] = useState('');
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(1); return localDate(d); });
  const [to, setTo] = useState(localDate());
  const q = (t, sel = '*') => () => supabase.from(t).select(sel).eq('store_id', store.id).order('created_at');

  async function excel() {
    setBusy('excel');
    try {
      const [cust, bills, items, prods, purch, pitems, exps, rets, ritems, wal, vou, jobs] = await Promise.all([
        fetchAll(q('customers')), fetchAll(q('bills')), fetchAll(() => supabase.from('bill_items').select('*').eq('store_id', store.id).order('id')),
        fetchAll(q('products')), fetchAll(q('purchases')), fetchAll(() => supabase.from('purchase_items').select('*').eq('store_id', store.id).order('id')),
        fetchAll(q('expenses')), fetchAll(q('returns')), fetchAll(() => supabase.from('return_items').select('*').eq('store_id', store.id).order('id')),
        fetchAll(q('wallet_moves')), fetchAll(q('vouchers')), fetchAll(q('jobs')),
      ]);
      const billNo = Object.fromEntries(bills.map((b) => [b.id, b.bill_no]));
      const custName = Object.fromEntries(cust.map((c) => [c.id, c.name]));
      const sheets = [
        sheet('Bills', bills.map((b) => ({ ...b, customer: custName[b.customer_id] || '', created_at: new Date(b.created_at).toLocaleString('en-IN'), cancelled: b.cancelled_at ? 'Yes' : '' })),
          ['bill_no', 'created_at', 'customer', 'subtotal', 'discount', 'gst_total', 'total', 'payment_mode', 'split', 'advance', 'wallet_used', 'voucher_used', 'returned', 'paid_at', 'paid_via', 'cancelled', 'created_by_name']),
        sheet('Bill items', items.map((i) => ({ ...i, bill_no: billNo[i.bill_id] })), ['bill_no', 'name', 'hsn', 'qty', 'price', 'gst_rate', 'cost']),
        sheet('Customers', cust, ['name', 'phone', 'gstin', 'birth_month', 'birth_day', 'points', 'wallet', 'credit_limit', 'ref_code', 'opted_out', 'consent_at', 'source', 'created_at']),
        sheet('Products', prods, ['name', 'group_name', 'variant', 'price', 'cost', 'gst_rate', 'hsn', 'barcode', 'unit', 'stock', 'low_at', 'loose', 'active']),
        sheet('Purchases', purch, ['bought_on', 'invoice_no', 'total', 'gst_total', 'paid_at', 'note', 'created_by_name']),
        sheet('Purchase items', pitems, ['purchase_id', 'name', 'qty', 'cost', 'gst_rate', 'batch', 'expiry']),
        sheet('Expenses', exps, ['spent_on', 'category', 'amount', 'paid_via', 'note', 'created_by_name']),
        sheet('Returns', rets.map((r) => ({ ...r, bill_no: billNo[r.bill_id] })), ['return_no', 'bill_no', 'amount', 'gst_total', 'refund_via', 'reason', 'created_at', 'created_by_name']),
        sheet('Return items', ritems, ['return_id', 'name', 'qty', 'amount', 'gst_rate']),
        sheet('Wallet', wal.map((w) => ({ ...w, customer: custName[w.customer_id] })), ['created_at', 'customer', 'amount', 'kind', 'via', 'note', 'by_name']),
        sheet('Gift vouchers', vou, ['code', 'amount', 'balance', 'paid_via', 'buyer_name', 'buyer_phone', 'for_name', 'valid_until', 'cancelled_at', 'created_at']),
        sheet('Orders', jobs.map((j) => ({ ...j, customer: custName[j.customer_id] })), ['job_no', 'customer', 'title', 'total', 'advance', 'status', 'due_on', 'created_at']),
      ];
      const blob = await writeExcelFile(sheets).toBlob();
      save(blob, `TillTalk backup ${store.name.replace(/[^A-Za-z0-9 ]+/g, '')} ${localDate()}.xlsx`);
      toast('Backup downloaded');
    } catch (e) { toast('Backup failed: ' + (e.message || e)); }
    setBusy('');
  }

  async function tally() {
    setBusy('tally');
    try {
      const bills = await fetchAll(() => supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(name,gstin)').eq('store_id', store.id).is('cancelled_at', null)
        .gte('created_at', new Date(from + 'T00:00:00').toISOString()).lte('created_at', new Date(to + 'T23:59:59').toISOString()).order('created_at'));
      const sc = (store.gstin || '').slice(0, 2);
      const party = (b) => (b.payment_mode === 'Credit' ? (b.customer?.name || 'Sundry Debtors') : b.payment_mode === 'UPI' ? 'UPI Collections' : b.payment_mode === 'Card' ? 'Card Collections' : 'Cash');
      const vch = bills.map((b) => {
        const f = +b.subtotal > 0 ? +b.total / +b.subtotal : 1;
        const inter = sc && b.customer?.gstin && b.customer.gstin.slice(0, 2) !== sc;
        const by = {};
        for (const i of b.bill_items) {
          const r = +i.gst_rate, v = +i.price * +i.qty * f;
          by[r] = by[r] || { tx: 0, tax: 0 }; by[r].tx += (v * 100) / (100 + r); by[r].tax += (v * r) / (100 + r);
        }
        const lines = [];
        let sum = 0;
        for (const [r, x] of Object.entries(by)) {
          lines.push([`Sales @${r}%`, x.tx]); sum += +amt(x.tx);
          if (+r > 0) {
            if (inter) { lines.push(['Output IGST', x.tax]); sum += +amt(x.tax); }
            else { lines.push(['Output CGST', x.tax / 2], ['Output SGST', x.tax / 2]); sum += +amt(x.tax / 2) * 2; }
          }
        }
        const round = +amt(+b.total - sum);
        if (Math.abs(round) >= 0.01) lines.push(['Round Off', round]);
        const d = new Date(b.created_at), ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const pl = party(b);
        // Split bills: each part goes to its own ledger
        const debits = b.payment_mode === 'Split' && b.split
          ? ['Cash', 'UPI', 'Card'].filter((k) => +b.split[k] > 0).map((k) => [k === 'Cash' ? 'Cash' : k === 'UPI' ? 'UPI Collections' : 'Card Collections', +b.split[k]])
          : [[pl, +b.total - +b.advance]];
        if (+b.advance > 0) debits.push(['Advances and Wallet', +b.advance]);
        return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>${ds}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${b.bill_no}</VOUCHERNUMBER><PARTYLEDGERNAME>${xml(debits[0][0])}</PARTYLEDGERNAME><NARRATION>TillTalk bill #${b.bill_no}${b.customer ? ' · ' + xml(b.customer.name) : ''}</NARRATION>`
          + debits.map(([l, a]) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(l)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${amt(a)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('')
          + lines.map(([l, a]) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(l)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(a)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('')
          + `</VOUCHER></TALLYMESSAGE>`;
      });
      const out = `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>${vch.join('\n')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
      save(new Blob([out], { type: 'application/xml' }), `TillTalk sales for Tally ${from} to ${to}.xml`);
      toast(`${bills.length} bills exported`);
    } catch (e) { toast('Export failed: ' + (e.message || e)); }
    setBusy('');
  }

  return (
    <>
      <section className="card">
        <h3>Full backup (Excel)</h3>
        <p className="mut" style={{ margin: 0 }}>Every bill, item, customer, product, purchase, expense, return, wallet entry and voucher, one sheet each. Keep a copy every month in Google Drive or email it to yourself.</p>
        <button className="btn" onClick={excel} disabled={!!busy}>{busy === 'excel' ? 'Preparing…' : 'Download backup'}</button>
        <span className="small mut">Your data is also backed up by the database every day. This file is your own extra copy.</span>
      </section>
      <section className="card">
        <h3>Sales for Tally</h3>
        <div className="grid2">
          <label>From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} max={localDate()} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <button className="btn ghost" onClick={tally} disabled={!!busy}>{busy === 'tally' ? 'Preparing…' : 'Download Tally file'}</button>
        <p className="small mut" style={{ margin: 0 }}>In Tally: Gateway → Import → Vouchers, and pick this file. First create these ledgers in Tally (or ask your accountant): Cash, UPI Collections, Card Collections, Advances and Wallet, Sales @5% (and one for each GST rate you use), Output CGST, Output SGST, Output IGST, Round Off, and a ledger for each credit customer under Sundry Debtors.</p>
      </section>
    </>
  );
}
