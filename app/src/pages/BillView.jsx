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
  for (const i of b.bill_items) t += `${i.name} x${+i.qty} = ${inr(i.price * i.qty)}\n`;
  if (+b.discount) t += `${W('Discount')}: -${inr(b.discount)}\n`;
  t += `\n*${W('Total')}: ${inr(b.total)}* (${b.payment_mode}${b.payment_mode === 'Credit' && !b.paid_at ? ', ' + W('pending') : ''})\n${W('Includes GST')} ${inr(b.gst_total)}${store.gstin ? ' · GSTIN ' + store.gstin : ''}\n`;
  if (b.payment_mode === 'UPI' && b.upi_confirmed_at) t += `Paid by UPI ✓\n`;
  if (b.payment_mode === 'Credit' && b.paid_at) t += `Paid on ${dstr(b.paid_at)}${b.paid_via ? ' by ' + b.paid_via : ''} ✓\n`;
  if (+b.advance) t += `Advance paid earlier: ${inr(b.advance)} · Paid now: ${inr(b.total - b.advance)}\n`;
  if (b.payment_mode === 'Credit' && !b.paid_at && store.upi_id) t += `\nPay ${inr(b.total - b.advance)} by UPI: ${payLink(store, b)}\n`;
  if (b.points_used) t += `Points used: ${b.points_used}\n`;
  if (b.customer && store.settings?.loyalty?.on && !b.cancelled_at) t += `${b.points_earned ? `${W('Points earned')}: ${b.points_earned} · ` : ''}${W('Your points')}: ${b.customer.points ?? 0}\n`;
  if (b.customer?.ref_code && store.settings?.referral?.on && !b.cancelled_at) t += `\nRefer a friend: share your code *${b.customer.ref_code}*. They get ${inr(store.settings.referral.new_discount || 0)} off their first bill${store.settings.referral.referrer_points ? ` and you get ${store.settings.referral.referrer_points} points` : ''}.\n`;
  return t + '\nThank you for shopping with us!';
}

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

  const load = () => supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(id,name,phone,gstin,points,ref_code), offer:campaigns(name,code)').eq('id', id).single().then(({ data }) => setB(data || false));
  useEffect(() => { load(); }, [id]);

  if (b === null) return <Loading />;
  if (b === false) return <><Back title="Bill" /><p className="mut">This bill wasn't found.</p></>;
  const due = b.payment_mode === 'Credit' && !b.paid_at && !b.cancelled_at;
  const upiWait = b.payment_mode === 'UPI' && !b.upi_confirmed_at && !b.cancelled_at;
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
        {b.bill_items.map((i) => <div className="r" key={i.id}><span>{i.name} × {+i.qty}</span><span>{inr(i.price * i.qty)}</span></div>)}
        <hr />
        {+b.discount > 0 && <div className="r"><span>{tr('Discount')}</span><span>−{inr(b.discount)}</span></div>}
        <div className="r"><span>{tr('GST included')}</span><span>{inr(b.gst_total)}</span></div>
        {+b.advance > 0 && <><div className="r"><span>Advance paid earlier</span><span>{inr(b.advance)}</span></div><div className="r"><span>Paid now</span><span>{inr(b.total - b.advance)}</span></div></>}
        <div className="r" style={{ fontWeight: 700, fontSize: 19 }}><span>Total · {b.payment_mode}</span><span>{inr(b.total)}</span></div>
        {b.payment_mode === 'UPI' && <div className="r"><span>Status</span><span>{b.upi_confirmed_at ? 'Paid ✓' : 'Waiting for payment'}</span></div>}
        {b.payment_mode === 'Credit' && <div className="r"><span>Status</span><span>{b.paid_at ? `Paid ${dstr(b.paid_at)}${b.paid_via ? ' by ' + b.paid_via : ''}` : 'Pending'}</span></div>}
      </div>
      <p className="small mut" style={{ margin: 0 }}>
        Made by {b.created_by_name || 'staff'}.{b.upi_confirmed_by ? ` UPI payment confirmed by ${b.upi_confirmed_by}.` : ''}{b.edited_at ? ` Edited by ${b.edited_by_name} on ${dstr(b.edited_at)}.` : ''}{b.offer ? ` Offer: ${b.offer.name} (${b.offer.code}).` : ''}
      </p>
      {b.cancelled_at && <p className="tag due" style={{ fontSize: 15, padding: '8px 12px', borderRadius: 10, margin: 0 }}>Cancelled on {dstr(b.cancelled_at)} by {b.cancelled_by_name}. Not counted in sales.</p>}

      {!b.cancelled_at && (
        <div className="row">
          {upiWait && <div className="card" style={{ borderColor: 'var(--warn)', width: '100%' }}>
            <b>Waiting for {inr(b.total - b.advance)} by UPI</b>
            <span className="small mut">Show the QR to the customer. Once the money arrives, confirm it and you can send the bill.</span>
            <div className="row">{store.upi_id && <button className="btn ghost" onClick={() => setQr(true)}>Show UPI QR</button>}<button className="btn" onClick={confirmUpi}>Payment received</button></div>
          </div>}
          {b.customer?.phone && !upiWait && (
            <a className="wa" href={waLink(b.customer.phone, billText(b, store))} target="_blank" rel="noopener"
               onClick={() => logManual(store.id, b.customer.id, 'bill', 'util', b.id, user.id)}>
              <Icon.wa /> Send bill on WhatsApp
            </a>
          )}
          {!upiWait && (b.payment_mode !== 'Credit' || due) && +b.total - +b.advance > 0 && (store.upi_id
            ? <button className="btn ghost" onClick={() => setQr(true)}>Show UPI QR for {inr(b.total - b.advance)}</button>
            : <p className="small mut" style={{ margin: 0 }}>Add your UPI ID in Settings to show a payment QR here.</p>)}
        </div>
      )}
      {due && <div className="row"><button className="btn ghost" onClick={() => paid('Cash')}>{tr('Paid in cash')}</button><button className="btn ghost" onClick={() => paid('UPI')}>{tr('Paid by UPI')}</button></div>}
      {can('editBill') && !b.cancelled_at && (
        <div className="row">
          <button className="btn ghost" onClick={() => nav(`/bill/${b.id}/edit`)}>{tr('Edit bill')}</button>
          <button className="btn danger" onClick={() => setAsk(true)}>{tr('Cancel bill')}</button>
        </div>
      )}
      <Link className="btn" to="/bill/new">{tr('Start a new bill')}</Link>
      {qr && <UpiQr store={store} amount={b.total - b.advance} note={`Bill ${b.bill_no}`} onClose={() => setQr(false)} onPaid={upiWait ? confirmUpi : (due ? async () => { await paid('UPI'); setQr(false); } : undefined)} />}
      {ask && <Confirm text={`Cancel bill #${b.bill_no} for ${inr(b.total)}? It stays in your records marked Cancelled, and is left out of sales.`} yes="Cancel bill" busy={busy} onYes={cancel} onNo={() => setAsk(false)} />}
    </>
  );
}
