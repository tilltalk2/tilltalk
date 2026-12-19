import { waAllowed } from '../lib/freeplan.jsx';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, waLink } from '../lib/format.js';
import { Back, Loading, Confirm } from '../lib/ui.jsx';
import { fmtQty } from '../lib/pickers.jsx';

const when = (t) => {
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
// Opens the WhatsApp tab straight away (so the phone doesn't block it), then fills it in once the order is saved.
async function thenWhatsApp(work, url) {
  if (!waAllowed()) { await work(); return; }
  const w = window.open('', '_blank');
  const ok = await work();
  if (!w) return;
  if (ok) w.location.href = url; else w.close();
}
const TABS = [['new', 'New'], ['accepted', 'Got it'], ['done', 'Done']];

// Orders customers sent from the shop's online page. New ones stay at the top until someone taps "Got it".
export default function WebOrders() {
  const { store } = useSession();
  const nav = useNavigate();
  const [tab, setTab] = useState('new');
  const [list, setList] = useState(null);
  const [counts, setCounts] = useState({});
  const [ask, setAsk] = useState(null);
  const load = async () => {
    let q = supabase.from('web_orders').select('*').eq('store_id', store.id).order('created_at', { ascending: tab !== 'done' }).limit(100);
    q = tab === 'done' ? q.in('status', ['billed', 'declined']) : q.eq('status', tab);
    const [{ data, error }, n, a] = await Promise.all([q,
      supabase.from('web_orders').select('id', { count: 'exact', head: true }).eq('store_id', store.id).eq('status', 'new'),
      supabase.from('web_orders').select('id', { count: 'exact', head: true }).eq('store_id', store.id).eq('status', 'accepted')]);
    if (error) { toast(/web_orders|schema cache/.test(error.message) ? 'Online orders aren\'t set up yet: run database script 16 in Supabase.' : friendly(error)); setList([]); return; }
    setList(data || []); setCounts({ new: n.count || 0, accepted: a.count || 0 });
  };
  useEffect(() => { load(); const tm = setInterval(load, 15000); return () => clearInterval(tm); }, [store.id, tab]);

  async function set(o, status) {
    const { error } = await supabase.rpc('web_order_set', { p_order: o.id, p_status: status });
    if (error) { toast(friendly(error)); return false; }
    load(); return true;
  }
  const first = (o) => o.name.split(' ')[0];
  const items = (o) => o.items.map((i) => `${i.name} × ${fmtQty(+i.qty)}${i.loose ? ' ' + (i.unit || 'kg') : ''}`).join(', ');
  const gotMsg = (o) => `Hi ${first(o)}, we got your order #${o.order_no} at ${store.name}: ${items(o)}. Total about ${inr(o.total)}. We'll let you know when it's ready.`;
  const noMsg = (o) => `Hi ${first(o)}, sorry, we can't take your order #${o.order_no} at ${store.name} right now. Please call us.`;

  return (
    <>
      <Back title="Online orders" />
      <div className="seg" role="tablist">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { setList(null); setTab(id); }}>{label}{counts[id] ? ` (${counts[id]})` : ''}</button>)}
      </div>
      {!list ? <Loading /> : !list.length ? <p className="empty">{tab === 'new' ? 'No new orders. Orders from your online shop page show here until someone taps "Got it".' : 'Nothing here yet.'}</p> : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map((o) => (
            <section key={o.id} className={'card weborder' + (o.status === 'new' ? ' fresh' : '')}>
              <div className="row" style={{ alignItems: 'baseline' }}>
                <b style={{ flex: '1 1 auto', fontSize: 17 }}>#{o.order_no} · {o.name}</b>
                <span className="small mut fixed">{when(o.created_at)}</span>
              </div>
              <a className="small" href={`tel:${o.phone}`}>{o.phone}</a>
              <ul className="woitems">
                {o.items.map((i, k) => <li key={k}><span>{i.name} × {fmtQty(+i.qty)}{i.loose ? ' ' + (i.unit || 'kg') : ''}</span><b>{inr(i.price * i.qty)}</b></li>)}
              </ul>
              <div className="row" style={{ justifyContent: 'space-between' }}><span className="mut">Total (about)</span><b style={{ flex: '0 0 auto' }}>{inr(o.total)}</b></div>
              {o.note && <span className="small">Note: {o.note}</span>}
              {o.seen_by && <span className="small mut">Seen by {o.seen_by}{o.status === 'billed' ? ' · billed' : o.status === 'declined' ? ' · declined' : ''}</span>}
              {o.status === 'new' && (
                <div className="row">
                  <button className="btn" onClick={() => thenWhatsApp(() => set(o, 'accepted'), waLink(o.phone, gotMsg(o)))}>Got it · tell customer</button>
                  <button className="btn ghost fixed" onClick={() => set(o, 'accepted')}>Got it</button>
                  <button className="btn danger fixed" onClick={() => setAsk(o)}>Decline</button>
                </div>
              )}
              {o.status === 'accepted' && (
                <div className="row">
                  <button className="btn" onClick={() => nav(`/bill/new?web=${o.id}`)}>Make bill</button>
                  <a className="wa fixed" href={waLink(o.phone, `Hi ${first(o)}, your order #${o.order_no} from ${store.name} is ready.`)} target="_blank" rel="noopener">Ready message</a>
                  <button className="btn danger fixed" onClick={() => setAsk(o)}>Decline</button>
                </div>
              )}
              {o.bill_id && <button className="chip" style={{ justifySelf: 'start' }} onClick={() => nav(`/bill/${o.bill_id}`)}>Open bill</button>}
            </section>
          ))}
        </div>
      )}
      {ask && <Confirm text={`Decline order #${ask.order_no} from ${ask.name}? WhatsApp opens so you can tell them.`} yes="Decline order"
        onYes={() => { const o = ask; setAsk(null); thenWhatsApp(() => set(o, 'declined'), waLink(o.phone, noMsg(o))); }} onNo={() => setAsk(null)} />}
    </>
  );
}
