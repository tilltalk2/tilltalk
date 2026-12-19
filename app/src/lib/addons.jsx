import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { supabase, friendly } from './supabase.js';
import { useSession, toast } from './session.jsx';
import { inr, dstr, localDate } from './format.js';

let cache = null, cacheAt = 0, cacheStore = null;
const subs = new Set();
export function refreshAddons() { cache = null; subs.forEach((f) => f()); }

async function load(store, plan) {
  if (cache && cacheStore === store.id && Date.now() - cacheAt < 60000) return cache;
  const [{ data: list }, { data: own }, { data: prices }] = await Promise.all([
    supabase.from('addons').select('*').order('sort'),
    supabase.from('store_addons').select('*').eq('store_id', store.id),
    supabase.from('store_addon_prices').select('*').eq('store_id', store.id),
  ]);
  const today = localDate();
  const disc = +(store.addon_discount_pct || 0);
  const map = {};
  for (const a of list || []) {
    const sp = (prices || []).find((x) => x.addon_id === a.id);
    const price = Math.round((sp ? +sp.price : +a.price) * (1 - disc / 100));
    const row = (own || []).find((x) => x.addon_id === a.id);
    const inPlan = (plan?.addons || []).includes(a.id);
    const paid = row && (!row.until || row.until >= today);
    map[a.id] = { ...a, price, base: +a.price, inPlan, until: row?.until || null, note: row?.note || '', on: price === 0 || inPlan || !!paid, trial: !!paid && /free/i.test(row?.note || '') };
  }
  cache = map; cacheAt = Date.now(); cacheStore = store.id;
  return map;
}

// { ready, has(id), info(id), all }
export function useAddons() {
  const { store, plan } = useSession();
  const [m, setM] = useState(cache && cacheStore === store?.id ? cache : null);
  useEffect(() => {
    if (!store) return;
    let live = true;
    const go = () => load(store, plan).then((x) => live && setM({ ...x })).catch(() => live && setM({}));
    go(); subs.add(go);
    return () => { live = false; subs.delete(go); };
  }, [store?.id, plan?.id, store?.addon_discount_pct]);
  return { ready: !!m, has: (id) => !m || !m[id] || m[id].on, info: (id) => m?.[id], all: m ? Object.values(m) : [] };
}

// Shown in place of a feature the shop hasn't added.
export function Locked({ id, children }) {
  const a = useAddons();
  if (!a.ready) return <p className="mut">Loading…</p>;
  if (a.has(id)) return children;
  const x = a.info(id);
  return (
    <div className="card" style={{ borderColor: 'var(--acc)' }}>
      <h3>{x.name}</h3>
      <p className="mut" style={{ margin: 0 }}>{x.description}</p>
      <b style={{ fontSize: 20 }}>{inr(x.price)} a month</b>
      {x.price < x.base && <span className="small" style={{ color: 'var(--good)' }}>Special price for you (usually {inr(x.base)})</span>}
      <BuyAddon x={x} />
    </div>
  );
}

// Pay for an add-on by UPI and send the reference (owner only).
export function BuyAddon({ x }) {
  const { store, role } = useSession();
  const [upi, setUpi] = useState(null);
  const [months, setMonths] = useState('12');
  const [utr, setUtr] = useState('');
  const [qr, setQr] = useState('');
  const [sent, setSent] = useState(null);
  const amt = x.price * (months === '12' ? 10 : 1);
  useEffect(() => {
    supabase.from('platform_settings').select('value').eq('key', 'upi').maybeSingle().then(({ data }) => setUpi(data?.value?.id || ''));
    supabase.from('plan_payments').select('*').eq('store_id', store.id).eq('addon_id', x.id).eq('status', 'submitted').limit(1).then(({ data }) => setSent(data?.[0] || null));
  }, [x.id]);
  useEffect(() => {
    if (!upi || !amt) return;
    QRCode.toDataURL(`upi://pay?pa=${encodeURIComponent(upi)}&pn=TillTalk&am=${amt.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`TillTalk ${x.id} ${store.ref_code || ''}`)}`, { margin: 1, width: 400 }).then(setQr);
  }, [upi, amt]);
  if (role !== 'owner') return <span className="small mut">Ask the shop owner to add this in Settings → Add-ons.</span>;
  if (sent) return <p className="note">Payment of {inr(sent.amount)} sent (ref {sent.utr}). TillTalk will switch it on once the money arrives.</p>;
  if (upi === null) return null;
  if (!upi) return <span className="small mut">Contact TillTalk to add this.</span>;
  async function send(e) {
    e.preventDefault();
    const { data, error } = await supabase.rpc('submit_addon_payment', { p_store: store.id, p_addon: x.id, p_months: +months, p_utr: utr.trim() });
    if (error) { toast(friendly(error)); return; }
    toast('Sent. TillTalk will switch it on shortly.');
    setSent({ id: data, amount: amt, utr: utr.trim() });
  }
  return (
    <form onSubmit={send} style={{ display: 'grid', gap: 8 }}>
      <div className="seg"><button type="button" className={months === '12' ? 'on' : ''} onClick={() => setMonths('12')}>1 year · {inr(x.price * 10)}</button><button type="button" className={months === '1' ? 'on' : ''} onClick={() => setMonths('1')}>1 month · {inr(x.price)}</button></div>
      {qr && <img src={qr} alt={`UPI QR to pay ${inr(amt)} to TillTalk`} style={{ width: 170, background: '#fff', borderRadius: 8, padding: 6 }} />}
      <span className="small mut">Pay {inr(amt)} to <b>{upi}</b> with any UPI app, then type the UPI reference (UTR).</span>
      <div className="row" style={{ gap: 8 }}>
        <input value={utr} onChange={(e) => setUtr(e.target.value.replace(/\s/g, ''))} placeholder="UPI reference number" aria-label="UPI reference number" required style={{ flex: 1 }} />
        <button className="btn ghost fixed">Send</button>
      </div>
    </form>
  );
}

// Settings card: every add-on, what's on, and buying.
export function AddonsCard() {
  const a = useAddons();
  const [open, setOpen] = useState(null);
  if (!a.ready || !a.all.length) return null;
  return (
    <section className="card">
      <h3>Add-ons</h3>
      {a.all.map((x) => (
        <div key={x.id} style={{ display: 'grid', gap: 6, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <div className="row" style={{ alignItems: 'baseline' }}>
            <b style={{ flex: 1 }}>{x.name}</b>
            <span className={'tag fixed ' + (x.on ? 'ok' : '')}>
              {x.price === 0 ? 'Free' : x.inPlan ? 'In your plan' : x.on ? (x.until ? `${x.trial ? 'Free trial' : 'Paid'} till ${dstr(x.until)}` : 'On') : `${inr(x.price)}/month`}
            </span>
          </div>
          <span className="small mut">{x.description}</span>
          {x.price > 0 && !x.inPlan && (!x.on || x.until) && (open === x.id ? <BuyAddon x={x} /> : <button className="chip" style={{ justifySelf: 'start' }} onClick={() => setOpen(x.id)}>{x.on ? 'Renew' : `Add for ${inr(x.price)}/month`}</button>)}
        </div>
      ))}
    </section>
  );
}
