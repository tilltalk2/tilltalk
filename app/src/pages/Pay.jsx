import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

// Public page a customer opens from the WhatsApp bill: pay the shop by UPI.
// Everything is in the link itself; nothing is looked up or stored.
export default function Pay() {
  const q = new URLSearchParams(location.search);
  const pa = q.get('pa') || '', pn = (q.get('pn') || '').slice(0, 80), tn = (q.get('tn') || '').slice(0, 60);
  const am = Math.round((+q.get('am') || 0) * 100) / 100;
  const ok = /^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(pa) && pa.length <= 100 && am > 0 && am < 1e7;
  const uri = `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${am.toFixed(2)}&cu=INR&tn=${encodeURIComponent(tn)}`;
  const [src, setSrc] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (ok) QRCode.toDataURL(uri, { margin: 1, width: 560 }).then(setSrc); }, [uri]);
  const amt = '₹' + am.toLocaleString('en-IN', { minimumFractionDigits: am % 1 ? 2 : 0, maximumFractionDigits: 2 });
  if (!ok) return <div className="auth"><div className="card"><h2>This payment link isn't complete</h2><p className="mut">Ask the shop to send it again.</p></div></div>;
  return (
    <div className="auth">
      <div className="card" style={{ textAlign: 'center' }}>
        <div className="small mut">Pay to</div>
        <h2 style={{ margin: 0 }}>{pn || pa}</h2>
        <div className="big">{amt}</div>
        {tn && <div className="small mut">{tn}</div>}
        <a className="btn" href={uri}>Pay with a UPI app</a>
        <div className="small mut">Or scan this with GPay, PhonePe, Paytm or any UPI app:</div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 10, width: 'min(260px,100%)', margin: '0 auto' }}>
          {src && <img src={src} alt={`UPI QR code to pay ${amt}`} style={{ width: '100%', display: 'block' }} />}
        </div>
        <button className="btn ghost" onClick={() => { navigator.clipboard?.writeText(pa).then(() => setCopied(true)); }}>{copied ? 'Copied' : `UPI ID: ${pa}`}</button>
        <p className="small mut" style={{ margin: 0 }}>The money goes straight to the shop's own UPI ID. Show the shop your payment confirmation.</p>
        <p className="small mut" style={{ margin: 0 }}>Billing by TillTalk</p>
      </div>
    </div>
  );
}
