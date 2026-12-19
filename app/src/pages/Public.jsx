import { Logo, AppIcon, PoweredBy } from '../lib/brand.jsx';
import { useEffect, useMemo, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { inr, waLink } from '../lib/format.js';

const alertBox = (m) => { const el = document.getElementById('shop-err'); if (el) { el.textContent = m; el.focus?.(); } };
const slugOf = () => decodeURIComponent(location.pathname.split('/')[2] || '');
const Page = ({ children }) => <div className="center" style={{ alignItems: 'flex-start' }}><div style={{ width: 'min(560px,100%)', display: 'grid', gap: 14, textAlign: 'left' }}>{children}</div></div>;
const Head = ({ s }) => (
  <div className="row" style={{ alignItems: 'center', gap: 12 }}>
    {s.logo && <img src={s.logo} alt="" style={{ height: 52, maxWidth: 110, background: '#fff', borderRadius: 10, padding: 4 }} />}
    <div><h2 style={{ margin: 0 }}>{s.name}</h2><span className="small mut">{[s.city, s.address].filter(Boolean).join(' · ')}</span></div>
  </div>
);
const Foot = () => <p style={{ margin: 0, textAlign: 'center' }}><PoweredBy /></p>;

// /shop/:slug — the shop's public product list; the order goes to the shop's WhatsApp.
export function Shop() {
  const [s, setS] = useState(undefined);
  const [q, setQ] = useState({});
  const [find, setFind] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.rpc('catalogue', { p_slug: slugOf() }).then(({ data }) => setS(data || null)); }, []);
  const groups = useMemo(() => {
    if (!s) return [];
    const fl = find.trim().toLowerCase(), by = {};
    for (const p of s.products) if (!fl || p.name.toLowerCase().includes(fl)) (by[p.group || ''] = by[p.group || ''] || []).push(p);
    return Object.entries(by);
  }, [s, find]);
  if (s === undefined) return <Page><p className="mut">Loading…</p></Page>;
  if (!s) return <Page><h2>Shop page not found</h2><p className="mut">This shop hasn't put its products online, or the link is wrong.</p><Foot /></Page>;
  const items = s.products.filter((p) => +q[p.id] > 0);
  const total = items.reduce((a, p) => a + p.price * q[p.id], 0);
  const step = (p) => (p.loose ? (['g', 'ml'].includes(p.unit) ? 100 : 0.5) : 1);
  const set = (p, by) => setQ((x) => ({ ...x, [p.id]: Math.max(0, Math.round(((+x[p.id] || 0) + by) * 1000) / 1000) }));
  const msg = (no) => `Hi ${s.name}, I'd like to order${no ? ` (order #${no})` : ''}:\n\n${items.map((p) => `• ${p.name} × ${q[p.id]}${p.loose ? ' ' + (p.unit || 'kg') : ''} = ${inr(p.price * q[p.id])}`).join('\n')}\n\nTotal about ${inr(total)}${name ? `\nName: ${name}` : ''}\n\n(Sent from your TillTalk shop page)`;
  const mobile = phone.replace(/\D/g, '').slice(-10);
  // Save the order for the shop's app, then open WhatsApp with it. The WhatsApp tab is opened
  // straight away so phones don't block it; if saving fails the order still goes on WhatsApp.
  async function send() {
    if (!name.trim()) { alertBox('Please enter your name'); return; }
    if (!/^[6-9]\d{9}$/.test(mobile)) { alertBox('Please enter your 10-digit mobile number'); return; }
    const w = window.open('', '_blank');
    setBusy(true);
    const { data, error } = await supabase.rpc('place_web_order', { p_slug: slugOf(), p_name: name.trim(), p_phone: mobile, p_items: items.map((p) => ({ id: p.id, qty: q[p.id] })), p_note: '' });
    setBusy(false);
    const no = !error && data?.[0]?.order_no;
    const url = waLink(s.phone, msg(no));
    if (w) w.location.href = url; else location.href = url;
    if (error && !/function|schema cache|not find/i.test(error.message || '')) { setSent({ err: friendly(error) }); return; }
    setSent({ no }); setQ({});
  }
  return (
    <Page>
      <Head s={s} />
      {s.booking && <a className="btn ghost" href={`/book/${slugOf()}`}>Book an appointment</a>}
      <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search products" aria-label="Search products" />
      {groups.map(([g, list]) => (
        <section key={g} style={{ display: 'grid', gap: 6 }}>
          {g && <h3 style={{ margin: '6px 0 0' }}>{g}</h3>}
          {list.map((p) => (
            <div key={p.id} className="item" style={{ cursor: 'default', opacity: p.out ? 0.5 : 1 }}>
              <div className="grow">{g ? p.variant || p.name : p.name}<div className="small mut">{inr(p.price)}{p.loose ? ` per ${p.unit || 'kg'}` : ''}{p.out ? ' · out of stock' : ''}</div></div>
              {!p.out && (+q[p.id] > 0
                ? <div className="qty"><button onClick={() => set(p, -step(p))} aria-label="Less">−</button><span>{q[p.id]}</span><button onClick={() => set(p, step(p))} aria-label="More">+</button></div>
                : <button className="chip" onClick={() => set(p, p.loose ? (['g', 'ml'].includes(p.unit) ? 500 : 1) : 1)}>Add</button>)}
            </div>
          ))}
        </section>
      ))}
      {!s.products.length && <p className="empty">No products listed yet.</p>}
      {sent && (sent.err
        ? <div className="card" role="status" style={{ borderColor: 'var(--warn)' }}><b>Your order went on WhatsApp</b><span className="small mut">{sent.err}</span></div>
        : <div className="card" role="status" style={{ borderColor: 'var(--good)' }}><b style={{ color: 'var(--good)' }}>✓ Order {sent.no ? `#${sent.no} ` : ''}sent to {s.name}</b><span className="small mut">Send the WhatsApp message that just opened. The shop will confirm the price and when it's ready.</span></div>)}
      {items.length > 0 && <div className="card" style={{ position: 'sticky', bottom: 10 }}>
        <b>{items.length} items · about {inr(total)}</b>
        <div className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" autoComplete="name" />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile number" aria-label="Your mobile number" inputMode="tel" autoComplete="tel" />
        </div>
        <span id="shop-err" className="small" role="alert" tabIndex={-1} style={{ color: 'var(--acc)' }} />
        <button className="wa" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send order on WhatsApp'}</button>
        <span className="small mut">The shop will confirm the price and when it's ready.</span>
      </div>}
      <Foot />
    </Page>
  );
}

// IST (or the shop's zone) wall-clock time to an exact moment.
function at(day, hhmm, tz) {
  const off = tz === 'Asia/Kolkata' ? '+05:30' : (() => { const m = -new Date(`${day}T12:00:00`).getTimezoneOffset(); return `${m >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`; })();
  return new Date(`${day}T${hhmm}:00${off}`);
}
const istDay = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);

// /book/:slug — ask the shop for an appointment.
export function Book() {
  const [s, setS] = useState(undefined);
  const [f, setF] = useState({ service: '', day: '', time: '', name: '', phone: '', note: '' });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.rpc('booking_info', { p_slug: slugOf() }).then(({ data }) => { setS(data || null); if (data) setF((x) => ({ ...x, service: data.services[0] || '', day: istDay(new Date()) })); }); }, []);
  if (s === undefined) return <Page><p className="mut">Loading…</p></Page>;
  if (!s) return <Page><h2>Booking not available</h2><p className="mut">This shop doesn't take online bookings, or the link is wrong.</p><Foot /></Page>;
  const days = Array.from({ length: 14 }, (_, k) => istDay(new Date(Date.now() + k * 864e5)));
  const taken = new Set((s.taken || []).map((t) => new Date(t).getTime()));
  const slots = [];
  if (f.day) {
    const [oh, om] = s.open.split(':').map(Number), [ch, cm] = s.close.split(':').map(Number);
    for (let m = oh * 60 + om; m + s.slot <= ch * 60 + cm; m += s.slot) {
      const hhmm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const t = at(f.day, hhmm, s.timezone);
      if (t.getTime() > Date.now() + 30 * 60000 && !taken.has(t.getTime())) slots.push(hhmm);
    }
  }
  const label = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const tl = (h) => { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'am' : 'pm'}`; };
  async function go(e) {
    e.preventDefault(); setErr('');
    if (!f.time) { setErr('Pick a time'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('book_slot', { p_slug: slugOf(), p_name: f.name, p_phone: f.phone, p_service: f.service, p_at: at(f.day, f.time, s.timezone).toISOString(), p_note: f.note });
    setBusy(false);
    if (error) setErr(friendly(error)); else setDone(true);
  }
  if (done) return <Page><Head s={s} /><div className="card"><h3>Request sent ✓</h3><p className="mut" style={{ margin: 0 }}>{s.name} will confirm your appointment for {label(f.day)} at {tl(f.time)} on WhatsApp or by phone.</p></div><Foot /></Page>;
  return (
    <Page>
      <Head s={s} />
      <form className="card" onSubmit={go}>
        <h3>Book an appointment</h3>
        {s.services.length > 0 && <label>Service<select value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}>{s.services.map((x) => <option key={x}>{x}</option>)}</select></label>}
        <span className="small mut">Day</span>
        <div className="chips">{days.map((d) => <button type="button" key={d} className="chip" style={f.day === d ? { borderColor: 'var(--acc)', color: 'var(--acc)' } : null} onClick={() => setF({ ...f, day: d, time: '' })}>{label(d)}</button>)}</div>
        <span className="small mut">Time</span>
        <div className="chips">{slots.map((h) => <button type="button" key={h} className="chip" style={f.time === h ? { borderColor: 'var(--acc)', color: 'var(--acc)' } : null} onClick={() => setF({ ...f, time: h })}>{tl(h)}</button>)}
          {!slots.length && <span className="small mut">No free times on this day.</span>}</div>
        <div className="grid2">
          <label>Your name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} /></label>
          <label>Mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
        </div>
        <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" maxLength={300} /></label>
        {err && <p className="err">{err}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Ask for this time'}</button>
        <span className="small mut">Your name and number go only to {s.name}, to confirm the booking.</span>
      </form>
      <Foot />
    </Page>
  );
}

// /fb?b=<bill>&k=<secret> — the customer rates their visit.
export function Feedback() {
  const p = new URLSearchParams(location.search);
  const b = p.get('b'), k = p.get('k');
  const [info, setInfo] = useState(undefined);
  const [r, setR] = useState(0);
  const [c, setC] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { supabase.rpc('feedback_info', { p_bill: b, p_token: k }).then(({ data }) => setInfo(data || null)); }, []);
  if (info === undefined) return <Page><p className="mut">Loading…</p></Page>;
  if (!info) return <Page><h2>Link not valid</h2><p className="mut">Please ask the shop for a new link.</p></Page>;
  async function send(e) {
    e.preventDefault(); setErr('');
    if (!r) { setErr('Tap the stars to rate'); return; }
    const { data, error } = await supabase.rpc('give_feedback', { p_bill: b, p_token: k, p_rating: r, p_comment: c });
    if (error) setErr(friendly(error)); else setRes(data || {});
  }
  const url = res?.review_url || info.review_url;
  if (res || info.given) return (
    <Page>
      <h2>Thank you! 🙏</h2>
      <p className="mut" style={{ margin: 0 }}>{(res ? r : info.given) >= 4 ? `We're glad you liked ${info.store}.` : `Sorry it wasn't better. ${info.store} will look into it.`}</p>
      {url && <a className="btn" href={url} target="_blank" rel="noopener">Share it on Google (30 seconds)</a>}
      <Foot />
    </Page>
  );
  return (
    <Page>
      <h2>How was your visit to {info.store}?</h2>
      <form className="card" onSubmit={send}>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }} role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={r === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setR(n)}
            style={{ fontSize: 40, background: 'none', border: 0, cursor: 'pointer', color: n <= r ? '#f5b301' : 'var(--line)' }}>★</button>)}
        </div>
        <textarea value={c} onChange={(e) => setC(e.target.value)} placeholder={r && r <= 3 ? 'What went wrong? The owner will read this.' : 'Anything you want to tell us? (optional)'} maxLength={500} aria-label="Comment" />
        {err && <p className="err">{err}</p>}
        <button className="btn">Send</button>
      </form>
      <Foot />
    </Page>
  );
}

// /me?c=<customer>&k=<secret> — a customer's own page: bills, dues, points, wallet, warranty.
export function MyAccount() {
  const p = new URLSearchParams(location.search);
  const [a, setA] = useState(undefined);
  useEffect(() => { supabase.rpc('my_account', { p_cust: p.get('c'), p_token: p.get('k') }).then(({ data }) => setA(data || null)); }, []);
  if (a === undefined) return <Page><p className="mut">Loading…</p></Page>;
  if (!a) return <Page><h2>Link not valid</h2><p className="mut">Please ask the shop for a new link.</p><Foot /></Page>;
  const dt = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Page>
      <Head s={{ name: a.store, logo: a.logo, city: a.city }} />
      <h3 style={{ margin: 0 }}>Hi {a.name.split(' ')[0]}</h3>
      <div className="kpis">
        {+a.due > 0 && <div className="kpi hot"><span className="small mut">To pay</span><b>{inr(a.due)}</b></div>}
        {a.loyalty && <div className="kpi"><span className="small mut">Points</span><b>{a.points}</b>{+a.point_value > 0 && <span className="small mut">worth {inr(a.points * a.point_value)}</span>}</div>}
        {+a.wallet > 0 && <div className="kpi"><span className="small mut">Wallet</span><b>{inr(a.wallet)}</b></div>}
      </div>
      {a.ref_code && <p className="note">Your referral code: <b>{a.ref_code}</b>. Share it with friends for a reward.</p>}
      {a.packages.length > 0 && <section className="card"><h3>Your packages</h3>{a.packages.map((x, k) => <div key={k} className="small">{x.name}{x.visits_left != null ? ` · ${x.visits_left} visits left` : ''}{x.ends_on ? ` · till ${dt(x.ends_on)}` : ''}</div>)}</section>}
      {a.warranty.length > 0 && <section className="card"><h3>Warranty</h3>{a.warranty.map((x, k) => <div key={k} className="small">{x.name}{x.serial ? ` (${x.serial})` : ''} · {new Date(x.until) >= new Date() ? `till ${dt(x.until)}` : `ended ${dt(x.until)}`}</div>)}</section>}
      <section style={{ display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0 }}>Your bills</h3>
        {a.bills.map((b) => (
          <div className="item" key={b.id} style={{ cursor: 'default', alignItems: 'flex-start' }}>
            <div className="grow">#{b.no} · {dt(b.at)}<div className="small mut">{b.items}</div></div>
            <div style={{ textAlign: 'right' }}><b>{inr(b.total)}</b>{+b.due > 0 && <div>{a.upi && b.k ? <a className="chip" href={`/pay?b=${b.id}&k=${b.k}`}>Pay {inr(b.due)}</a> : <span className="tag due">{inr(b.due)} due</span>}</div>}</div>
          </div>
        ))}
        {!a.bills.length && <p className="empty">No bills yet.</p>}
      </section>
      <a className="btn ghost" href={waLink(a.phone, 'Hi')} target="_blank" rel="noopener">Message the shop</a>
      <Foot />
    </Page>
  );
}

// /join/:slug — "scan for your bill": the customer gives their number at the counter,
// then sees their bill here as soon as the cashier saves it.
export function Join() {
  const [s, setS] = useState(undefined);
  const [f, setF] = useState({ name: '', phone: '', offers: true });
  const [me, setMe] = useState(null);
  const [bill, setBill] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { supabase.rpc('counter_info', { p_slug: slugOf() }).then(({ data }) => setS(data || null)); }, []);
  useEffect(() => {
    if (!me) return;
    const since = Date.now() - 60000;
    const look = () => supabase.rpc('my_account', { p_cust: me.c, p_token: me.k }).then(({ data }) => {
      const b = data?.bills?.find((x) => new Date(x.at).getTime() > since);
      if (b) setBill(b);
    });
    const tm = setInterval(look, 5000); return () => clearInterval(tm);
  }, [me]);
  if (s === undefined) return <Page><p className="mut">Loading…</p></Page>;
  if (!s) return <Page><h2>Shop not found</h2><Foot /></Page>;
  async function go(e) {
    e.preventDefault(); setErr('');
    const { data, error } = await supabase.rpc('counter_join', { p_slug: slugOf(), p_phone: f.phone, p_name: f.name, p_offers: f.offers });
    if (error) setErr(friendly(error)); else setMe(data);
  }
  if (me) return (
    <Page>
      <Head s={s} />
      {bill ? <div className="card" style={{ borderColor: 'var(--good)' }}>
        <h3>Your bill #{bill.no}: {inr(bill.total)}</h3>
        <span className="small mut">{bill.items}</span>
        <a className="btn" href={`/me?c=${me.c}&k=${me.k}`}>See your bill{bill.due > 0 ? ' and pay' : ''}</a>
      </div> : <div className="card"><h3>Thanks{me.name && !/^Customer \d/.test(me.name) ? `, ${me.name.split(' ')[0]}` : ''}! ✓</h3><p className="mut" style={{ margin: 0 }}>The cashier can see you now. Your bill will appear here and on WhatsApp.</p></div>}
      <a className="btn ghost" href={`/me?c=${me.c}&k=${me.k}`}>My bills{s.loyalty ? ' and points' : ''}</a>
      <Foot />
    </Page>
  );
  return (
    <Page>
      <Head s={s} />
      <form className="card" onSubmit={go}>
        <h3>Get your bill on WhatsApp</h3>
        <label>Mobile number<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" autoComplete="tel" required /></label>
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" maxLength={80} /></label>
        <label className="sw"><input type="checkbox" checked={f.offers} onChange={(e) => setF({ ...f, offers: e.target.checked })} /> Send me offers{s.loyalty ? ' and my points' : ''} on WhatsApp</label>
        {err && <p className="err">{err}</p>}
        <button className="btn">Continue</button>
        <span className="small mut">Your number goes only to {s.name}. You can stop messages any time.</span>
      </form>
      <Foot />
    </Page>
  );
}
