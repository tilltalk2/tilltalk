import { Logo, AppIcon, PoweredBy } from '../lib/brand.jsx';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabase.js';

// Public page a customer opens from the WhatsApp bill to pay the shop by UPI.
// The link carries the bill's id and secret; the shop name, UPI ID and amount
// come from TillTalk, so nobody can make this page pay someone else.
export default function Pay() {
  const q = new URLSearchParams(location.search);
  const b = q.get('b') || '', k = q.get('k') || '';
  const [info, setInfo] = useState(undefined);
  const [src, setSrc] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/.test(b) || !/^[0-9a-f]{32}$/.test(k)) { setInfo(null); return; }
    supabase.rpc('pay_info', { p_bill: b, p_token: k }).then(({ data }) => setInfo(data || null));
  }, []);
  const uri = info ? `upi://pay?pa=${encodeURIComponent(info.upi)}&pn=${encodeURIComponent(info.store)}&am=${(+info.amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Bill ' + info.bill_no)}` : '';
  useEffect(() => { if (info?.state === 'due') QRCode.toDataURL(uri, { margin: 1, width: 560 }).then(setSrc); }, [uri]);
  if (info === undefined) return <div className="auth"><div className="card"><p className="mut">Loading…</p></div></div>;
  if (!info) return <div className="auth"><div className="card"><h2>This payment link isn't valid</h2><p className="mut">Ask the shop to send it again.</p></div></div>;
  const amt = '₹' + (+info.amount).toLocaleString('en-IN', +info.amount % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  if (info.state !== 'due') return (
    <div className="auth"><div className="card" style={{ textAlign: 'center' }}>
      <h2 style={{ margin: 0 }}>{info.store}</h2>
      <p>{info.state === 'paid' ? `Bill ${info.bill_no} is already paid. Thank you!` : `Bill ${info.bill_no} was cancelled, so nothing is due.`}</p>
    </div></div>
  );
  return (
    <div className="auth">
      <div className="card" style={{ textAlign: 'center' }}>
        <div className="small mut">Pay to</div>
        <h2 style={{ margin: 0 }}>{info.store}</h2>
        <div className="big">{amt}</div>
        <div className="small mut">Bill {info.bill_no}</div>
        <a className="btn" href={uri}>Pay with a UPI app</a>
        <div className="small mut">Or scan this with GPay, PhonePe, Paytm or any UPI app:</div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 10, width: 'min(260px,100%)', margin: '0 auto' }}>
          {src && <img src={src} alt={`UPI QR code to pay ${amt}`} style={{ width: '100%', display: 'block' }} />}
        </div>
        <button className="btn ghost" onClick={() => { navigator.clipboard?.writeText(info.upi).then(() => setCopied(true)); }}>{copied ? 'Copied' : `UPI ID: ${info.upi}`}</button>
        <p className="small mut" style={{ margin: 0 }}>The money goes straight to the shop's own UPI ID. Show the shop your payment confirmation.</p>
        <p style={{ margin: 0 }}><PoweredBy text="Billing by" /></p>
      </div>
    </div>
  );
}
