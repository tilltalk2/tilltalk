import { isSimple, canSpeak, sayAmount } from '../lib/uimode.js';
import { getLang } from '../lib/i18n.js';
import { t as tr, billWords } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, tstr, waLink } from '../lib/format.js';
import { Back, Confirm, Loading, Icon } from '../lib/ui.jsx';

export function billText(b, store) {
  const W = billWords(store.settings?.msg_lang);
  let t = `*${store.name}*\n${W('Bill')} #${b.bill_no} · ${dstr(b.created_at)}\n${b.customer ? W('Customer') + ': ' + b.customer.name + (b.customer.gstin ? ' · GSTIN ' + b.customer.gstin : '') + '\n' : ''}\n`;
  for (const i of b.bill_items) t += `${i.name} x${+i.qty} = ${inr(i.price * i.qty)}${i.serial ? ` (SN ${i.serial})` : ''}${i.warranty_months ? ` · ${i.warranty_months} months warranty` : ''}\n`;
  if (+b.discount) t += `${W('Discount')}: -${inr(b.discount)}\n`;
  t += `\n*${W('Total')}: ${inr(b.total)}* (${modeText(b)}${b.payment_mode === 'Credit' && !b.paid_at ? ', ' + W('pending') : ''})\n${W('Includes GST')} ${inr(b.gst_total)}${store.gstin ? ' · GSTIN ' + store.gstin : ''}\n`;
  if (b.payment_mode === 'UPI' && b.upi_confirmed_at) t += `Paid by UPI ✓\n`;
  if (+b.wallet_used) t += `Paid from wallet: ${inr(b.wallet_used)}\n`;
  if (+b.voucher_used) t += `Paid by gift voucher: ${inr(b.voucher_used)}\n`;
  if (+b.returned) t += `Returned: ${inr(b.returned)}\n`;
  if (b.payment_mode === 'Credit' && b.paid_at) t += `Paid on ${dstr(b.paid_at)}${b.paid_via ? ' by ' + b.paid_via : ''} ✓\n`;
  if (jobAdv(b) > 0) t += `Advance paid earlier: ${inr(jobAdv(b))} · Paid now: ${inr(b.total - b.advance)}\n`;
  if (b.payment_mode === 'Credit' && !b.paid_at && store.upi_id) t += `\nPay ${inr(b.total - b.advance)} by UPI: ${payLink(store, b)}\n`;
  if (b.points_used) t += `Points used: ${b.points_used}\n`;
  if (b.customer && store.settings?.loyalty?.on && !b.cancelled_at) t += `${b.points_earned ? `${W('Points earned')}: ${b.points_earned} · ` : ''}${W('Your points')}: ${b.customer.points ?? 0}\n`;
  if (b.customer?.ref_code && store.settings?.referral?.on && !b.cancelled_at) t += `\nRefer a friend: share your code *${b.customer.ref_code}*. They get ${inr(store.settings.referral.new_discount || 0)} off their first bill${store.settings.referral.referrer_points ? ` and you get ${store.settings.referral.referrer_points} points` : ''}.\n`;
  if (b.pay_token && !b.cancelled_at && !store.settings?.feedback_off) t += `\nHow did we do? Rate us: ${location.origin}/fb?b=${b.id}&k=${b.pay_token}\n`;
  if (b.customer?.access_token && !b.cancelled_at) t += `Your bills, points and dues: ${location.origin}/me?c=${b.customer.id}&k=${b.customer.access_token}\n`;
  if (store.settings?.bill_terms) t += `\n${store.settings.bill_terms}\n`;
  return t + '\nThank you for shopping with us!';
}

// Advance paid on an order (the rest of "advance" is wallet, voucher or returns taken off dues)
export const jobAdv = (b) => Math.max(0, +b.advance - +(b.wallet_used || 0) - +(b.voucher_used || 0) - +(b.due_cut || 0));
export const modeText = (b) => (b.payment_mode === 'Split' && b.split
  ? ['Cash', 'UPI', 'Card'].filter((k) => +b.split[k] > 0).map((k) => `${k} ${inr(b.split[k])}`).join(' + ') || 'Split'
  : b.payment_mode);
// What the UPI QR should ask for
export const upiDue = (b) => (b.payment_mode === 'Split' ? +(b.split?.UPI || 0) : Math.max(0, +b.total - +b.advance));

export const upiUri = (store, amt, note) =>
  `upi://pay?pa=${encodeURIComponent(store.upi_id)}&pn=${encodeURIComponent(store.name)}&am=${(+amt).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;

// A link anyone can open to pay the shop by UPI (no login needed).
// A link anyone can open to pay this bill by UPI (no login). It carries the bill's
// own secret, so the page can't be made to pay anyone but this shop.
export const payLink = (store, b) => (store.upi_id && b?.pay_token ? `${location.origin}/pay?b=${b.id}&k=${b.pay_token}` : '');

export function UpiQr({ store, amount, note, onClose, onPaid }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(upiUri(store, amount, note), { margin: 1, width: 560 }).then(setSrc); }, [store, amount, note]);
  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="card" style={{ textAlign: 'center' }}>
        <h3>Scan to pay {inr(amount)}</h3>
        <div style={{ background: '#fff', borderRadius: 12, padding: 10, width: 'min(280px,100%)', margin: '0 auto' }}>
          {src ? <img src={src} alt={`UPI QR code for ${inr(amount)}`} style={{ width: '100%', display: 'block' }} /> : 'Loading…'}
        </div>
        <p className="small mut" style={{ margin: 0 }}>{store.name} · UPI ID {store.upi_id}<br />Works with any UPI app: GPay, PhonePe, Paytm, BHIM.</p>
        {onPaid ? <>
          <button className="btn" onClick={onPaid}>Payment received</button>
          <button className="btn ghost" onClick={onClose}>Not yet</button>
          <p className="small mut" style={{ margin: 0 }}>Tap “Payment received” only after you see {inr(amount)} arrive on the shop's UPI app or soundbox.</p>
        </> : <button className="btn" onClick={onClose}>Done</button>}
      </div>
    </div>
  );
}

export async function logManual(store_id, customer_id, kind, category, ref, user_id) {
  await supabase.from('messages').insert({ store_id, customer_id, kind, category, ref, channel: 'manual', status: 'sent', created_by: user_id, sent_at: new Date().toISOString() });
}

export default function BillView() {
  const { id } = useParams();
  const { store, can, user } = useSession();
  const nav = useNavigate();
  const [b, setB] = useState(null);
  const [qr, setQr] = useState(() => new URLSearchParams(location.search).get('qr') === '1');
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const [rets, setRets] = useState([]);
  const [ret, setRet] = useState(false);
  const [pr, setPr] = useState(false);
  const load = () => {
    supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(id,name,phone,gstin,points,ref_code,access_token), offer:campaigns(name,code)').eq('id', id).single().then(({ data }) => setB(data || false));
    supabase.from('returns').select('*, return_items(*)').eq('bill_id', id).order('created_at').then(({ data }) => setRets(data || []));
  };
  useEffect(() => { load(); }, [id]);

  if (b === null) return <Loading />;
  if (b === false) return <><Back title="Bill" /><p className="mut">This bill wasn't found.</p></>;
  const due = b.payment_mode === 'Credit' && !b.paid_at && !b.cancelled_at;
  const upiWait = (b.payment_mode === 'UPI' || (b.payment_mode === 'Split' && +b.split?.UPI > 0)) && !b.upi_confirmed_at && !b.cancelled_at && upiDue(b) > 0;
  const left = b.bill_items.some((i) => +i.price > 0 && +i.qty > rets.reduce((a, r) => a + r.return_items.filter((x) => x.bill_item_id === i.id).reduce((q, x) => q + +x.qty, 0), 0) + 0.0005);
  async function confirmUpi() {
    const { error } = await supabase.rpc('confirm_upi', { p_bill: b.id });
    setQr(false);
    if (error) toast(friendly(error)); else { toast('UPI payment confirmed'); load(); }
  }

  async function paid(via) {
    const { error } = await supabase.rpc('mark_bill_paid', { p_bill: b.id, p_via: via });
    if (error) toast(friendly(error)); else { toast('Marked as paid'); load(); }
  }
  async function cancel() {
    setBusy(true);
    const { error } = await supabase.rpc('cancel_bill', { p_bill: b.id });
    setBusy(false); setAsk(false);
    if (error) toast(friendly(error)); else { toast('Bill cancelled'); load(); }
  }

  return (
    <>
      <Back title={`Bill #${b.bill_no}`} />
      <div className="rcpt">
        <h3>{store.name}</h3>
        <div className="small">{store.city}{store.gstin ? ' · GSTIN ' + store.gstin : ''}</div>
        <hr />
        <div className="r"><span>{dstr(b.created_at)}, {tstr(b.created_at)}</span><span>{b.customer?.name || 'Walk-in'}</span></div>
        <hr />
        {b.bill_items.map((i) => <div className="r" key={i.id}><span>{i.name} × {+i.qty}{i.serial ? <><br /><span className="small">SN {i.serial}{i.warranty_months ? ` · warranty ${i.warranty_months} months` : ''}</span></> : i.warranty_months ? <><br /><span className="small">Warranty {i.warranty_months} months</span></> : null}</span><span>{inr(i.price * i.qty)}</span></div>)}
        <hr />
        {+b.discount > 0 && <div className="r"><span>{tr('Discount')}</span><span>−{inr(b.discount)}</span></div>}
        <div className="r"><span>{tr('GST included')}</span><span>{inr(b.gst_total)}</span></div>
        <div className="r" style={{ fontWeight: 700, fontSize: 19 }}><span>Total</span><span>{inr(b.total)}</span></div>
        {jobAdv(b) > 0 && <div className="r"><span>Advance paid earlier</span><span>{inr(jobAdv(b))}</span></div>}
        {+b.wallet_used > 0 && <div className="r"><span>Paid from wallet</span><span>{inr(b.wallet_used)}</span></div>}
        {+b.voucher_used > 0 && <div className="r"><span>Gift voucher</span><span>{inr(b.voucher_used)}</span></div>}
        {+b.due_cut > 0 && <div className="r"><span>Returns taken off</span><span>{inr(b.due_cut)}</span></div>}
        <div className="r"><span>{b.payment_mode === 'Credit' ? 'On credit' : +b.advance > 0 ? 'Paid now' : 'Paid'} · {modeText(b)}</span><span>{inr(b.total - b.advance)}</span></div>
        {rets.map((r) => <div className="r" key={r.id}><span>Return #{r.return_no} · {r.refund_via === 'Wallet' ? 'store credit' : r.refund_via === 'Dues' ? 'off dues' : r.refund_via}</span><span>−{inr(r.amount)}</span></div>)}
        {(b.payment_mode === 'UPI' || (b.payment_mode === 'Split' && +b.split?.UPI > 0)) && <div className="r"><span>UPI</span><span>{b.upi_confirmed_at ? 'Paid ✓' : 'Waiting for payment'}</span></div>}
        {b.payment_mode === 'Credit' && <div className="r"><span>Status</span><span>{b.paid_at ? `Paid ${dstr(b.paid_at)}${b.paid_via ? ' by ' + b.paid_via : ''}` : 'Pending'}</span></div>}
      </div>
      <p className="small mut" style={{ margin: 0 }}>
        Made by {b.created_by_name || 'staff'}.{b.upi_confirmed_by ? ` UPI payment confirmed by ${b.upi_confirmed_by}.` : ''}{b.edited_at ? ` Edited by ${b.edited_by_name} on ${dstr(b.edited_at)}.` : ''}{b.offer ? ` Offer: ${b.offer.name} (${b.offer.code}).` : ''}
      </p>
      {b.cancelled_at && <p className="tag due" style={{ fontSize: 15, padding: '8px 12px', borderRadius: 10, margin: 0 }}>Cancelled on {dstr(b.cancelled_at)} by {b.cancelled_by_name}. Not counted in sales.</p>}

      {!b.cancelled_at && (
        <div className="row">
          {upiWait && <div className="card" style={{ borderColor: 'var(--warn)', width: '100%' }}>
            <b>Waiting for {inr(upiDue(b))} by UPI</b>
            <span className="small mut">Show the QR to the customer. Once the money arrives, confirm it and you can send the bill.</span>
            <div className="row">{store.upi_id && <button className="btn ghost" onClick={() => setQr(true)}>Show UPI QR</button>}<button className="btn" onClick={confirmUpi}>Payment received</button></div>
          </div>}
          {b.customer?.phone && !upiWait && (
            <a className="wa" href={waLink(b.customer.phone, billText(b, store))} target="_blank" rel="noopener"
               onClick={() => logManual(store.id, b.customer.id, 'bill', 'util', b.id, user.id)}>
              <Icon.wa /> Send bill on WhatsApp
            </a>
          )}
          {!b.customer?.phone && !upiWait && <WalkInSend b={b} store={store} />}
          {!upiWait && (b.payment_mode !== 'Credit' || due) && b.payment_mode !== 'Split' && +b.total - +b.advance > 0 && (store.upi_id
            ? <button className="btn ghost" onClick={() => setQr(true)}>Show UPI QR for {inr(b.total - b.advance)}</button>
            : <p className="small mut" style={{ margin: 0 }}>Add your UPI ID in Settings to show a payment QR here.</p>)}
        </div>
      )}
      {due && <div className="row"><button className="btn ghost" onClick={() => paid('Cash')}>{tr('Paid in cash')}</button><button className="btn ghost" onClick={() => paid('UPI')}>{tr('Paid by UPI')}</button></div>}
      <div className="row">
        <button className="btn ghost" onClick={() => setPr(true)}>Print</button>
        {!b.cancelled_at && left && <button className="btn ghost" onClick={() => setRet(true)}>Return items</button>}
      </div>
      {rets.length > 0 && <div className="row">{rets.map((r) => <Link key={r.id} className="chip" to={`/print/return/${r.id}`}>Credit note #{r.return_no}</Link>)}</div>}
      {can('editBill') && !b.cancelled_at && !+b.returned && (
        <div className="row">
          <button className="btn ghost" onClick={() => nav(`/bill/${b.id}/edit`)}>{tr('Edit bill')}</button>
          <button className="btn danger" onClick={() => setAsk(true)}>{tr('Cancel bill')}</button>
        </div>
      )}
      {pr && <PrintMenu store={store} to={(f) => `/print/bill/${b.id}?f=${f}`} onClose={() => setPr(false)} />}
      {ret && <ReturnForm b={b} rets={rets} onClose={() => setRet(false)} onDone={() => { setRet(false); load(); }} />}
      {isSimple() && canSpeak() && <button className="btn ghost" onClick={() => sayAmount(b.total, getLang())}>🔊 Hear the total</button>}
      <Link className="btn" to="/bill/new">{tr('Start a new bill')}</Link>
      {qr && <UpiQr store={store} amount={upiWait ? upiDue(b) : b.total - b.advance} note={`Bill ${b.bill_no}`} onClose={() => setQr(false)} onPaid={upiWait ? confirmUpi : (due ? async () => { await paid('UPI'); setQr(false); } : undefined)} />}
      {ask && <Confirm text={`Cancel bill #${b.bill_no} for ${inr(b.total)}? It stays in your records marked Cancelled, and is left out of sales.`} yes="Cancel bill" busy={busy} onYes={cancel} onNo={() => setAsk(false)} />}
    </>
  );
}

// Choose how to print: shop receipt (58/80 mm thermal) or A4 tax invoice.
export function PrintMenu({ store, to, onClose }) {
  const nav = useNavigate();
  const w = store.settings?.printer || '80';
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Print">
      <div className="card">
        <h3>Print</h3>
        <button className="btn" onClick={() => nav(to('r' + w))}>Receipt ({w} mm printer)</button>
        <button className="btn ghost" onClick={() => nav(to('a4'))}>A4 tax invoice</button>
        <button className="btn ghost" onClick={() => nav(to('r' + w) + '&dup=1')}>Duplicate copy</button>
        <p className="small mut" style={{ margin: 0 }}>Opens your phone's print screen. Choose your Bluetooth or USB printer, or “Save as PDF” to share the bill as a file. Set the receipt width in Settings → Bills and printing.</p>
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

// Take goods back against this bill.
function ReturnForm({ b, rets, onClose, onDone }) {
  const done = (id) => rets.reduce((a, r) => a + r.return_items.filter((x) => x.bill_item_id === id).reduce((q, x) => q + +x.qty, 0), 0);
  const lines = b.bill_items.filter((i) => +i.price > 0).map((i) => ({ ...i, left: Math.round((+i.qty - done(i.id)) * 1000) / 1000 })).filter((i) => i.left > 0);
  const [q, setQ] = useState({});
  const credit = b.payment_mode === 'Credit' && !b.paid_at;
  const [via, setVia] = useState(credit ? 'Dues' : 'Cash');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const f = +b.subtotal > 0 ? +b.total / +b.subtotal : 1;
  const amt = lines.reduce((a, i) => a + (Math.min(+q[i.id] || 0, i.left) * +i.price * f), 0);
  async function go(e) {
    e.preventDefault(); setErr('');
    const p = lines.filter((i) => +q[i.id] > 0).map((i) => ({ item: i.id, qty: Math.min(+q[i.id], i.left) }));
    if (!p.length) { setErr('Enter how many of each item are coming back.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('create_return', { p_bill: b.id, p_lines: p, p_via: via, p_reason: why.trim() });
    setBusy(false);
    if (error) { setErr(friendly(error)); return; }
    toast(`Return #${data[0].return_no}: ${inr(data[0].amount)} ${via === 'Wallet' ? 'added to wallet' : via === 'Dues' ? 'taken off dues' : 'to give back'}`);
    onDone();
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Return items">
      <form className="card" onSubmit={go} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3>Return items · bill #{b.bill_no}</h3>
        {lines.map((i) => (
          <div className="bx" key={i.id} style={{ color: 'var(--ink)', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{i.name}<br /><span className="small mut">{inr(i.price * f)} each · {i.left} can come back</span></span>
            <input aria-label={`How many ${i.name} returned`} style={{ width: 90 }} type="number" min="0" max={i.left} step="any" inputMode="decimal" value={q[i.id] || ''} onChange={(e) => setQ({ ...q, [i.id]: e.target.value })} placeholder="0" />
          </div>
        ))}
        <span className="small mut">How is the money given back?</span>
        <div className="seg">
          {[['Cash', 'Cash'], ['UPI', 'UPI'], b.customer_id && ['Wallet', 'Store credit'], credit && ['Dues', 'Take off dues']].filter(Boolean).map(([k, l]) =>
            <button type="button" key={k} className={via === k ? 'on' : ''} onClick={() => setVia(k)}>{l}</button>)}
        </div>
        <label>Reason<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. wrong size, damaged" maxLength={200} /></label>
        <b>{via === 'Wallet' ? 'Store credit' : via === 'Dues' ? 'Taken off dues' : 'Give back'}: {inr(amt)}</b>
        <span className="small mut">Items go back into stock. The owner is told. A credit note is made for your GST records.</span>
        {err && <p className="err">{err}</p>}
        <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save return'}</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
      </form>
    </div>
  );
}

// Walk-in bill (no customer saved): type the customer's mobile to send the bill on WhatsApp.
function WalkInSend({ b, store }) {
  const [open, setOpen] = useState(false);
  const [ph, setPh] = useState('');
  const d = ph.replace(/\D/g, '').slice(-10);
  const good = /^[6-9]\d{9}$/.test(d);
  if (!open) return <button className="wa" onClick={() => setOpen(true)}><Icon.wa /> Send bill on WhatsApp</button>;
  return (
    <form className="card" style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); if (good) window.open(waLink(d, billText(b, store)), '_blank'); }}>
      <label>Customer's WhatsApp number<input autoFocus inputMode="tel" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="10-digit mobile" /></label>
      <div className="row">
        <button className="wa" disabled={!good}><Icon.wa /> Send</button>
        <button type="button" className="btn ghost fixed" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <span className="small mut">Tip: type the customer's mobile when making the bill, and the bill is sent to them and they're saved for reminders and offers.</span>
    </form>
  );
}
