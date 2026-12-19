import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, tstr, ago, waLink } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';
import { fmtQty } from '../lib/pickers.jsx';

const ST = { new: 'New', packed: 'Packed', out: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };
const NEXT = { new: 'packed', packed: 'out', out: 'delivered' };

export default function Deliveries() { return <><Back title="Home delivery" /><Locked id="delivery"><DeliveryList /></Locked></>; }

// Phone and WhatsApp orders: take the order, pack, send out with a delivery person, bill.
function DeliveryList() {
  const { store } = useSession();
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [tab, setTab] = useState('open');
  const [f, setF] = useState(null);
  const [prods, setProds] = useState([]);
  const [find, setFind] = useState('');
  const load = () => {
    let q = supabase.from('deliveries').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(100);
    q = tab === 'open' ? q.in('status', ['new', 'packed', 'out']) : q.in('status', ['delivered', 'cancelled']);
    q.then(({ data }) => setList(data || []));
  };
  useEffect(() => { load(); const tm = setInterval(load, 20000); return () => clearInterval(tm); }, [store.id, tab]);
  useEffect(() => { if (f && !prods.length) fetchAll(() => supabase.from('products').select('id,name,price,gst_rate,unit,loose').eq('store_id', store.id).eq('active', true).order('name')).then(setProds); }, [!!f]);

  async function lookup(phone) {
    const p = tenDigits(phone);
    if (p.length !== 10) return;
    const { data } = await supabase.from('customers').select('name,address').eq('store_id', store.id).eq('phone', p).maybeSingle();
    if (data) setF((x) => ({ ...x, name: x.name || data.name, address: x.address || data.address }));
  }
  const addItem = (p) => setF((x) => {
    const ix = x.items.findIndex((i) => i.product_id === p.id);
    if (ix >= 0) return { ...x, items: x.items.map((i, k) => (k === ix ? { ...i, qty: i.qty + 1 } : i)) };
    return { ...x, items: [...x.items, { product_id: p.id, name: p.name, price: +p.price, qty: 1, gst_rate: +p.gst_rate }] };
  });
  async function save(e) {
    e.preventDefault();
    const items = f.items.filter((i) => i.qty > 0);
    if (!items.length) { toast('Add items'); return; }
    const { data, error } = await supabase.rpc('create_delivery', { p_store: store.id, p_phone: f.phone, p_name: f.name, p_address: f.address, p_items: items, p_cod: f.cod, p_note: f.note });
    if (error) { toast(friendly(error)); return; }
    toast(`Delivery order #${data[0].order_no} saved`); setF(null); load();
  }
  async function move(d, status, extra = {}) {
    const { error } = await supabase.from('deliveries').update({ status, ...extra, ...(status === 'delivered' ? { delivered_at: new Date().toISOString() } : {}) }).eq('id', d.id);
    if (error) toast(friendly(error)); else load();
  }
  const msg = (d) => d.status === 'out'
    ? `Hi ${d.name.split(' ')[0]}, your order #${d.order_no} from ${store.name} is on the way${d.rider ? ` with ${d.rider}` : ''}. Amount: ${inr(d.total)}${d.cod ? ' (pay on delivery)' : ''}.`
    : d.status === 'delivered' ? `Hi ${d.name.split(' ')[0]}, your order #${d.order_no} from ${store.name} was delivered. Thank you!`
    : `Hi ${d.name.split(' ')[0]}, we got your order #${d.order_no} at ${store.name}: ${d.items.map((i) => `${i.name} × ${fmtQty(i.qty)}`).join(', ')}. Total ${inr(d.total)}. We'll tell you when it's on the way.`;
  const fl = find.trim().toLowerCase();
  return (
    <>
      <div className="row"><div className="seg" style={{ flex: 1 }}><button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Open</button><button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Done</button></div>
        <button className="btn fixed" onClick={() => setF({ phone: '', name: '', address: '', items: [], cod: true, note: '' })}>New order</button></div>
      {f && <form className="card" onSubmit={save}>
        <h3>New delivery order</h3>
        <div className="grid2">
          <label>Customer mobile<input value={f.phone} onChange={(e) => { setF({ ...f, phone: e.target.value }); lookup(e.target.value); }} inputMode="tel" required /></label>
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        </div>
        <label>Address<textarea value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} maxLength={300} required /></label>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search products to add" aria-label="Search products to add" />
        {fl && <div className="chips">{prods.filter((p) => p.name.toLowerCase().includes(fl)).slice(0, 20).map((p) => <button type="button" key={p.id} className="chip" onClick={() => { addItem(p); setFind(''); }}>{p.name}<b>{inr(p.price)}</b></button>)}</div>}
        {f.items.map((i, k) => (
          <div className="bx" key={k} style={{ color: 'var(--ink)', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{i.name}</span>
            <input aria-label={`Quantity of ${i.name}`} type="number" min="0" step="any" style={{ width: 70 }} value={i.qty} onChange={(e) => setF({ ...f, items: f.items.map((x, j) => (j === k ? { ...x, qty: +e.target.value } : x)) })} />
            <b>{inr(i.price * i.qty)}</b>
          </div>
        ))}
        <b>Total {inr(f.items.reduce((a, i) => a + i.price * i.qty, 0))}</b>
        <label className="sw"><input type="checkbox" checked={f.cod} onChange={(e) => setF({ ...f, cod: e.target.checked })} /> Pay on delivery (cash or UPI to the delivery person)</label>
        <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. ring the bell, deliver after 6 pm" maxLength={300} /></label>
        <div className="row"><button className="btn">Save order</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button></div>
      </form>}
      {!list ? <Loading /> : list.map((d) => (
        <div className="card" key={d.id}>
          <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>#{d.order_no} · {d.name}</b><span className={'tag ' + (d.status === 'delivered' ? 'ok' : d.status === 'cancelled' ? 'due' : '')}>{ST[d.status]}</span></div>
          <span className="small mut">{d.phone} · {d.address}</span>
          <span className="small">{d.items.map((i) => `${i.name} × ${fmtQty(i.qty)}`).join(', ')}</span>
          <span className="small mut">{ago(d.created_at)}, {tstr(d.created_at)} · {inr(d.total)}{d.cod ? ' · pay on delivery' : ''}{d.rider ? ` · ${d.rider}` : ''}{d.note ? ` · ${d.note}` : ''}</span>
          <div className="chips">
            {NEXT[d.status] === 'out' && <button className="chip" onClick={() => { const r = prompt('Who is delivering?', d.rider || ''); if (r !== null) move(d, 'out', { rider: r.trim().slice(0, 60) }); }}>Send out</button>}
            {NEXT[d.status] && NEXT[d.status] !== 'out' && <button className="chip" onClick={() => move(d, NEXT[d.status])}>Mark {ST[NEXT[d.status]].toLowerCase()}</button>}
            <a className="chip" href={waLink(d.phone, msg(d))} target="_blank" rel="noopener">WhatsApp update</a>
            {!d.bill_id && d.status !== 'cancelled' && <button className="chip" onClick={() => nav(`/bill/new?delivery=${d.id}`)}>Make bill</button>}
            {d.bill_id && <button className="chip" onClick={() => nav(`/bill/${d.bill_id}`)}>View bill</button>}
            {['new', 'packed'].includes(d.status) && <button className="chip" onClick={() => move(d, 'cancelled')}>Cancel</button>}
          </div>
        </div>
      ))}
      {list && !list.length && <p className="empty">{tab === 'open' ? 'No open delivery orders.' : 'Nothing here yet.'}</p>}
    </>
  );
}
