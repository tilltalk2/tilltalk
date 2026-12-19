import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, waLink, GST_RATES } from '../lib/format.js';
import { useAddons, BuyAddon } from '../lib/addons.jsx';

const saveSettings = async (store, patch, onSaved, msg = 'Saved') => {
  const { error } = await supabase.from('stores').update({ settings: { ...(store.settings || {}), ...patch } }).eq('id', store.id);
  if (error) { toast(friendly(error)); return false; }
  toast(msg); onSaved?.(); return true;
};

// Shrink a picked image to a small logo stored with the shop's settings.
function shrinkImage(file, max = 240) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let out = c.toDataURL('image/png');
      if (out.length > 60000) out = c.toDataURL('image/jpeg', 0.85);
      res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file isn\'t a picture')); };
    img.src = url;
  });
}

// Logo, address, terms and printer width for bills.
export function BillSettings({ store, onSaved }) {
  const st = store.settings || {};
  const [f, setF] = useState({ logo: st.logo || '', address: st.address || '', terms: st.bill_terms || '', printer: st.printer || '80', fb: !st.feedback_off });
  const [busy, setBusy] = useState(false);
  async function pick(e) {
    const file = e.target.files?.[0]; if (!file) return;
    try { setF({ ...f, logo: await shrinkImage(file) }); } catch (x) { toast(x.message); }
  }
  async function save(e) {
    e.preventDefault(); setBusy(true);
    await saveSettings(store, { logo: f.logo || null, address: f.address.trim().slice(0, 200), bill_terms: f.terms.trim().slice(0, 300), printer: f.printer, feedback_off: !f.fb }, onSaved);
    setBusy(false);
  }
  return (
    <form className="card" onSubmit={save}>
      <h3>Bills and printing</h3>
      <div className="row" style={{ alignItems: 'center' }}>
        {f.logo ? <img src={f.logo} alt="Shop logo" style={{ maxHeight: 64, maxWidth: 140, background: '#fff', borderRadius: 8, padding: 4 }} /> : <span className="small mut">No logo yet</span>}
        <label className="btn ghost fixed" style={{ cursor: 'pointer' }}>{f.logo ? 'Change logo' : 'Add logo'}<input type="file" accept="image/*" onChange={pick} style={{ display: 'none' }} /></label>
        {f.logo && <button type="button" className="chip" onClick={() => setF({ ...f, logo: '' })}>Remove</button>}
      </div>
      <label>Shop address (printed on bills)<textarea value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} maxLength={200} placeholder="Shop no, street, area, PIN" /></label>
      <label>Terms or note at the bottom of bills<textarea value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} rows={2} maxLength={300} placeholder="e.g. Exchange within 7 days with bill. No cash refunds on sale items." /></label>
      <label>Receipt printer width
        <select value={f.printer} onChange={(e) => setF({ ...f, printer: e.target.value })}><option value="58">58 mm (2 inch)</option><option value="80">80 mm (3 inch)</option></select>
      </label>
      <label className="sw"><input type="checkbox" checked={f.fb} onChange={(e) => setF({ ...f, fb: e.target.checked })} /> Ask customers to rate us on the WhatsApp bill</label>
      <p className="small mut" style={{ margin: 0 }}>Low ratings come to you as alerts, so you can call the customer. Happy customers are sent to your Google review link.</p>
      <button className="btn ghost" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

// Owner-only limits for staff.
export function Controls({ store, onSaved }) {
  const st = store.settings || {};
  const [f, setF] = useState({ cap: st.staff_max_disc_pct ?? '', limit: st.credit_limit ?? '', margin: st.min_margin_pct ?? 5 });
  async function save(e) {
    e.preventDefault();
    await saveSettings(store, {
      staff_max_disc_pct: f.cap === '' ? null : Math.min(100, Math.max(0, +f.cap)),
      credit_limit: f.limit === '' ? null : Math.max(0, +f.limit),
      min_margin_pct: f.margin === '' ? 5 : Math.min(90, Math.max(0, +f.margin)),
    }, onSaved);
  }
  return (
    <form className="card" onSubmit={save}>
      <h3>Controls</h3>
      <div className="grid2">
        <label>Most discount a cashier can give (%)<input value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} type="number" min="0" max="100" step="0.5" inputMode="decimal" placeholder="No limit" /></label>
        <label>Credit limit per customer (₹)<input value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} type="number" min="0" inputMode="decimal" placeholder="No limit" /></label>
        <label>Warn me when profit on an item falls below (%)<input value={f.margin} onChange={(e) => setF({ ...f, margin: e.target.value })} type="number" min="0" max="90" inputMode="decimal" /></label>
      </div>
      <p className="small mut" style={{ margin: 0 }}>Above the discount limit, the cashier taps “Ask owner” and you say yes or no from your phone (Home → Discount requests). Cashiers can't give credit beyond the limit; you can set a different limit for a customer on their page.</p>
      <button className="btn ghost">Save</button>
    </form>
  );
}

// Online catalogue and appointment booking pages.
export function PublicPages(props) {
  const a = useAddons();
  if (a.ready && !a.has('online')) return <section className="card"><h3>Online shop page and booking</h3><span className="small mut">{a.info('online').description}. Add-on: {inr(a.info('online').price)}/month.</span><BuyAddon x={a.info('online')} /></section>;
  return <PublicPagesInner {...props} />;
}
function PublicPagesInner({ store, onSaved }) {
  const st = store.settings || {};
  const [f, setF] = useState({ cat: !!st.catalogue_on, book: !!st.booking_on, services: (st.services || []).join(', '), open: st.open_at || '10:00', close: st.close_at || '20:00', slot: String(st.slot_minutes || 30) });
  const [qr, setQr] = useState('');
  const base = location.origin;
  async function save(e) {
    e.preventDefault();
    const { data: slug, error } = await supabase.rpc('set_public_pages', { p_store: store.id, p_catalogue: f.cat, p_booking: f.book });
    if (error) { toast(friendly(error)); return; }
    const { data: fresh } = await supabase.from('stores').select('settings').eq('id', store.id).single();
    await saveSettings({ ...store, settings: fresh?.settings || store.settings }, {
      services: f.services.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30),
      open_at: f.open, close_at: f.close, slot_minutes: Math.min(240, Math.max(10, +f.slot || 30)),
    }, onSaved);
    if (slug && f.cat) QRCode.toDataURL(`${base}/shop/${slug}`, { margin: 1, width: 400 }).then(setQr);
  }
  useEffect(() => { if (store.slug && st.catalogue_on) QRCode.toDataURL(`${base}/shop/${store.slug}`, { margin: 1, width: 400 }).then(setQr); }, [store.slug]);
  return (
    <form className="card" onSubmit={save}>
      <h3>Online shop page and booking</h3>
      <label className="sw" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={f.cat} onChange={(e) => setF({ ...f, cat: e.target.checked })} /> <span><b>Online catalogue</b><br /><span className="small mut">A page with your products and prices. Customers pick items and send the order to your WhatsApp. Cost prices and stock counts are never shown.</span></span></label>
      <label className="sw" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={f.book} onChange={(e) => setF({ ...f, book: e.target.checked })} /> <span><b>Appointment booking</b><br /><span className="small mut">Customers pick a time; you confirm it in Appointments.</span></span></label>
      {f.book && <>
        <label>Services (comma separated)<input value={f.services} onChange={(e) => setF({ ...f, services: e.target.value })} placeholder="Haircut, Facial, Eye test" /></label>
        <div className="row3">
          <label>Opens<input type="time" value={f.open} onChange={(e) => setF({ ...f, open: e.target.value })} /></label>
          <label>Closes<input type="time" value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} /></label>
          <label>Slot (minutes)<input type="number" min="10" max="240" value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })} /></label>
        </div>
      </>}
      {store.slug && (st.catalogue_on || st.booking_on) && <div style={{ display: 'grid', gap: 6 }}>
        {st.catalogue_on && <span className="small">Shop page: <a href={`/shop/${store.slug}`} target="_blank" rel="noopener">{base}/shop/{store.slug}</a></span>}
        {st.booking_on && <span className="small">Booking page: <a href={`/book/${store.slug}`} target="_blank" rel="noopener">{base}/book/{store.slug}</a></span>}
        {qr && <img src={qr} alt="QR code for your shop page" style={{ width: 160, background: '#fff', borderRadius: 8, padding: 6 }} />}
        <span className="small mut">Print the QR for your counter, or share the links on WhatsApp status and Instagram.</span>
      </div>}
      <button className="btn ghost">Save</button>
    </form>
  );
}

// Refer another shop to TillTalk.
export function ReferShop({ store }) {
  const [code, setCode] = useState('');
  const [by, setBy] = useState(null);
  useEffect(() => { if (store.referred_by) supabase.from('stores').select('name').eq('id', store.referred_by).maybeSingle().then(({ data }) => setBy(data?.name || 'another shop')); }, [store.referred_by]);
  const link = `${location.origin}/register?ref=${store.ref_code}`;
  const text = `I use TillTalk for billing and WhatsApp reminders at ${store.name}. It's simple and works on any phone. Sign up with my code ${store.ref_code}: ${link}`;
  const young = Date.now() - new Date(store.created_at) < 30 * 864e5;
  async function save(e) {
    e.preventDefault();
    const { data, error } = await supabase.rpc('set_store_referrer', { p_store: store.id, p_code: code.trim() });
    if (error) toast(friendly(error)); else { toast(`Thanks! Saved: referred by ${data}`); setBy(data); }
  }
  if (!store.ref_code) return null;
  return (
    <section className="card">
      <h3>Refer a shop</h3>
      <p className="mut" style={{ margin: 0 }}>Your code: <b style={{ fontSize: 18, letterSpacing: 1 }}>{store.ref_code}</b>. When a shop you refer joins and pays, TillTalk gives you a free month.</p>
      <a className="wa" href={waLink('', text)} target="_blank" rel="noopener">Share on WhatsApp</a>
      {by ? <span className="small mut">You joined through {by}.</span> : young && (
        <form className="row" onSubmit={save} style={{ gap: 8 }}>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Code of the shop that told you" aria-label="Referral code" style={{ flex: 1 }} maxLength={10} />
          <button className="btn ghost fixed">Save</button>
        </form>
      )}
    </section>
  );
}

// Memberships and packages the shop sells.
export function Packages({ store }) {
  const [list, setList] = useState([]);
  const [f, setF] = useState(null);
  const load = () => supabase.from('packages').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [store.id]);
  async function save(e) {
    e.preventDefault();
    const row = { store_id: store.id, name: f.name.trim(), price: +f.price || 0, gst_rate: +f.gst, visits: f.visits ? +f.visits : null, days: f.days ? +f.days : null, discount_pct: f.disc ? +f.disc : null };
    if (!row.visits && !row.days && !row.discount_pct) { toast('Give it visits, days or a member discount.'); return; }
    const { error } = f.id ? await supabase.from('packages').update(row).eq('id', f.id) : await supabase.from('packages').insert(row);
    if (error) toast(friendly(error)); else { setF(null); load(); toast('Saved'); }
  }
  async function remove(p) { await supabase.from('packages').update({ active: false }).eq('id', p.id); setF(null); load(); }
  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'center' }}><h3 style={{ flex: 1 }}>Memberships and packages</h3><button className="btn ghost fixed" onClick={() => setF({ name: '', price: '', gst: '18', visits: '', days: '', disc: '' })}>Add</button></div>
      <div className="list">
        {list.map((p) => (
          <button className="item" key={p.id} onClick={() => setF({ id: p.id, name: p.name, price: String(+p.price), gst: String(+p.gst_rate), visits: p.visits ?? '', days: p.days ?? '', disc: p.discount_pct ?? '' })} style={{ textAlign: 'left', width: '100%', background: 'none', border: 0, color: 'inherit', font: 'inherit' }}>
            <div className="grow">{p.name}<div className="small mut">{[p.visits && `${p.visits} visits`, p.days && `valid ${p.days} days`, p.discount_pct && `${+p.discount_pct}% off bills`].filter(Boolean).join(' · ')}</div></div>
            <b>{inr(p.price)}</b>
          </button>
        ))}
        {!list.length && <p className="empty">e.g. “10 haircuts for ₹1,500”, or “Gold member: 10% off for a year”.</p>}
      </div>
      {f && <form onSubmit={save} style={{ display: 'grid', gap: 10 }}>
        <div className="grid2">
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={60} /></label>
          <label>Price (₹)<input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} type="number" min="0" inputMode="decimal" required /></label>
          <label>Visits included<input value={f.visits} onChange={(e) => setF({ ...f, visits: e.target.value })} type="number" min="1" inputMode="numeric" placeholder="Optional" /></label>
          <label>Valid for (days)<input value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} type="number" min="1" inputMode="numeric" placeholder="Optional" /></label>
          <label>Member discount on bills (%)<input value={f.disc} onChange={(e) => setF({ ...f, disc: e.target.value })} type="number" min="0" max="100" inputMode="decimal" placeholder="Optional" /></label>
          <label>GST<select value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })}>{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select></label>
        </div>
        <div className="row"><button className="btn ghost">Save</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button>{f.id && <button type="button" className="btn danger" onClick={() => remove(f)}>Remove</button>}</div>
      </form>}
      <span className="small mut">Sell a package from the bill screen (it appears under “Packages”). Visits are counted on the customer's page.</span>
    </section>
  );
}

// Pay the TillTalk plan fee by UPI, then send the reference number.
export function PayPlan({ store, plans }) {
  const [upi, setUpi] = useState(null);
  const [f, setF] = useState({ plan: store.plan_id, months: '12', utr: '' });
  const [qr, setQr] = useState('');
  const [sent, setSent] = useState([]);
  useEffect(() => {
    supabase.from('platform_settings').select('value').eq('key', 'upi').maybeSingle().then(({ data }) => setUpi(data?.value?.id || ''));
    supabase.from('plan_payments').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(5).then(({ data }) => setSent(data || []));
  }, [store.id]);
  const p = plans.find((x) => x.id === f.plan);
  const amt = p ? (f.months === '12' ? p.price * 10 : +p.price) : 0;
  useEffect(() => {
    if (!upi || !amt) { setQr(''); return; }
    QRCode.toDataURL(`upi://pay?pa=${encodeURIComponent(upi)}&pn=TillTalk&am=${amt.toFixed(2)}&cu=INR&tn=${encodeURIComponent('TillTalk ' + (store.ref_code || store.phone))}`, { margin: 1, width: 400 }).then(setQr);
  }, [upi, amt]);
  async function send(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('submit_plan_payment', { p_store: store.id, p_plan: f.plan, p_months: +f.months, p_utr: f.utr.trim() });
    if (error) { toast(friendly(error)); return; }
    toast('Sent. TillTalk will confirm it shortly.');
    setF({ ...f, utr: '' });
    supabase.from('plan_payments').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(5).then(({ data }) => setSent(data || []));
  }
  if (upi === null) return null;
  if (!upi) return <p className="small mut" style={{ margin: 0 }}>Paying online will be available soon. TillTalk will contact you about your plan fee.</p>;
  return (
    <form onSubmit={send} style={{ display: 'grid', gap: 10 }}>
      <b>Pay your plan fee</b>
      {store.paid_until && <span className="small mut">Paid until {new Date(store.paid_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
      <div className="grid2">
        <label>Plan<select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>{plans.filter((x) => +x.price > 0).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>For<select value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })}><option value="12">1 year (2 months free)</option><option value="1">1 month</option></select></label>
      </div>
      {amt > 0 && <>
        <b style={{ fontSize: 20 }}>{inr(amt)}</b>
        {qr && <img src={qr} alt={`UPI QR to pay ${inr(amt)} to TillTalk`} style={{ width: 180, background: '#fff', borderRadius: 8, padding: 6 }} />}
        <span className="small mut">Scan with any UPI app, or pay to <b>{upi}</b>. Then type the 12-digit UPI reference (UTR) shown in your app.</span>
        <div className="row" style={{ gap: 8 }}>
          <input value={f.utr} onChange={(e) => setF({ ...f, utr: e.target.value.replace(/\s/g, '') })} placeholder="UPI reference number" aria-label="UPI reference number" style={{ flex: 1 }} required />
          <button className="btn ghost fixed">Send</button>
        </div>
      </>}
      {sent.map((x) => <span key={x.id} className="small mut">{inr(x.amount)} · ref {x.utr} · {x.status === 'submitted' ? 'waiting for TillTalk' : x.status}</span>)}
    </form>
  );
}

// The QR customers scan at the counter to get their bill on WhatsApp.
export function CounterQr({ store }) {
  const [slug, setSlug] = useState(store.slug || null);
  const [qr, setQr] = useState('');
  const [poster, setPoster] = useState(false);
  useEffect(() => { if (slug) QRCode.toDataURL(`${location.origin}/join/${slug}`, { margin: 1, width: 600 }).then(setQr); }, [slug]);
  async function make() {
    const { data, error } = await supabase.rpc('counter_slug', { p_store: store.id });
    if (error) toast(friendly(error)); else setSlug(data);
  }
  useEffect(() => { if (poster) setTimeout(() => window.print(), 400); }, [poster]);
  if (poster) return (
    <div style={{ position: 'fixed', inset: 0, background: '#fff', color: '#000', zIndex: 50, display: 'grid', placeItems: 'center', textAlign: 'center', padding: 20 }}>
      <style>{'@page { size: A5; margin: 10mm } @media print { .noprint { display: none } } '}</style>
      <div style={{ font: '20px Arial', display: 'grid', gap: 10, justifyItems: 'center' }}>
        {store.settings?.logo && <img src={store.settings.logo} alt="" style={{ maxHeight: 60 }} />}
        <b style={{ fontSize: 28 }}>{store.name}</b>
        <div style={{ fontSize: 26, fontWeight: 700 }}>Scan to get your bill on WhatsApp</div>
        <img src={qr} alt="QR code" style={{ width: 260 }} />
        <div>No paper. Earn points. Get special offers.</div>
        <div className="noprint" style={{ display: 'flex', gap: 8 }}><button className="btn" onClick={() => window.print()}>Print</button><button className="btn ghost" onClick={() => setPoster(false)}>Close</button></div>
      </div>
    </div>
  );
  return (
    <section className="card">
      <h3>“Scan for your bill” QR</h3>
      <p className="small mut" style={{ margin: 0 }}>Put this at the counter. Customers scan it and type their number; it appears on your bill screen to tap, so nobody reads numbers out in the queue. They're saved as customers, with their yes to offers.</p>
      {slug ? <>
        {qr && <img src={qr} alt="Counter QR code" style={{ width: 160, background: '#fff', borderRadius: 8, padding: 6 }} />}
        <button className="btn ghost" onClick={() => setPoster(true)}>Print the counter poster</button>
      </> : <button className="btn ghost" onClick={make}>Make my counter QR</button>}
    </section>
  );
}
