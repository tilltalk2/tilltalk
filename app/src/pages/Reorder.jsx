import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, waLink } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back, Loading } from '../lib/ui.jsx';
import { fmtQty } from '../lib/pickers.jsx';

const poText = (store, po, sup) => `*Order from ${store.name}* (PO #${po.po_no})\n\n${po.items.map((i) => `• ${i.name}: ${fmtQty(i.qty)}`).join('\n')}${po.note ? `\n\nNote: ${po.note}` : ''}\n\nPlease confirm the rate and delivery date. Thank you!${sup ? '' : ''}`;

// What to reorder, purchase orders to suppliers, and what we owe suppliers.
export default function Reorder() {
  const { store, can } = useSession();
  const nav = useNavigate();
  const [prods, setProds] = useState(null);
  const [sups, setSups] = useState([]);
  const [pos, setPos] = useState([]);
  const [dues, setDues] = useState([]);
  const [qty, setQty] = useState({});
  const [pick, setPick] = useState({});
  const [last, setLast] = useState(null);
  const load = () => {
    fetchAll(() => supabase.from('products').select('id,name,stock,low_at,reorder_qty,cost,supplier_id,unit').eq('store_id', store.id).eq('active', true).not('stock', 'is', null).order('name')).then(setProds);
    supabase.from('suppliers').select('id,name,phone').eq('store_id', store.id).order('name').then(({ data }) => setSups(data || []));
    supabase.from('purchase_orders').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(50).then(({ data }) => setPos(data || []));
    supabase.from('purchases').select('id,total,bought_on,invoice_no,supplier_id').eq('store_id', store.id).is('paid_at', null).order('bought_on').limit(500).then(({ data }) => setDues(data || []));
  };
  useEffect(() => { load(); }, [store.id]);
  const low = useMemo(() => (prods || []).filter((p) => p.low_at != null && +p.stock <= +p.low_at), [prods]);
  const suggest = (p) => +p.reorder_qty || Math.max(1, Math.ceil(+p.low_at * 2 - +p.stock));
  const supName = (id) => sups.find((s) => s.id === id)?.name || 'No supplier set';
  const groups = useMemo(() => { const g = {}; for (const p of low) (g[p.supplier_id || ''] = g[p.supplier_id || ''] || []).push(p); return Object.entries(g); }, [low]);

  async function order(sid, list) {
    const items = list.filter((p) => pick[p.id] !== false).map((p) => ({ product_id: p.id, name: p.name, qty: +(qty[p.id] ?? suggest(p)), cost: p.cost ?? '' })).filter((i) => i.qty > 0);
    if (!items.length) { toast('Pick at least one item'); return; }
    const { data, error } = await supabase.rpc('create_po', { p_store: store.id, p_supplier: sid || null, p_items: items, p_note: '' });
    if (error) { toast(friendly(error)); return; }
    toast(`Purchase order #${data[0].po_no} made`);
    const sup = sups.find((s) => s.id === sid);
    setLast({ no: data[0].po_no, href: sup?.phone ? waLink(sup.phone, poText(store, { po_no: data[0].po_no, items }, sup)) : null, name: sup?.name });
    load();
  }
  async function setStatus(po, status) {
    const { error } = await supabase.from('purchase_orders').update({ status }).eq('id', po.id);
    if (error) toast(friendly(error)); else load();
  }
  if (!prods) return <><Back title="Reorder and suppliers" /><Loading /></>;
  const dueBy = {}; for (const d of dues) (dueBy[d.supplier_id || ''] = dueBy[d.supplier_id || ''] || []).push(d);
  return (
    <>
      <Back title="Reorder and suppliers" />
      {last && <div className="card" style={{ borderColor: 'var(--good)' }}>
        <b>Purchase order #{last.no} made</b>
        {last.href ? <a className="wa" href={last.href} target="_blank" rel="noopener" onClick={() => setLast(null)}>Send to {last.name} on WhatsApp</a> : <span className="small mut">Add the supplier's mobile number to send orders on WhatsApp.</span>}
      </div>}
      <section style={{ display: 'grid', gap: 10 }}>
        <h3>Running low ({low.length})</h3>
        {groups.map(([sid, list]) => (
          <div className="card" key={sid}>
            <b>{supName(sid)}</b>
            {list.map((p) => (
              <div className="bx" key={p.id} style={{ color: 'var(--ink)', alignItems: 'center', gap: 8 }}>
                <label className="sw" style={{ flex: 1 }}><input type="checkbox" checked={pick[p.id] !== false} onChange={(e) => setPick({ ...pick, [p.id]: e.target.checked })} /> {p.name}<span className="small mut"> · {fmtQty(p.stock)} left</span></label>
                <input aria-label={`Order quantity for ${p.name}`} type="number" min="0" step="any" inputMode="decimal" style={{ width: 80 }} value={qty[p.id] ?? suggest(p)} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} />
              </div>
            ))}
            {can('settings') && <button className="btn ghost" onClick={() => order(sid, list)}>{sups.find((s) => s.id === sid)?.phone ? 'Order on WhatsApp' : 'Make purchase order'}</button>}
          </div>
        ))}
        {!low.length && <p className="empty">Nothing is running low. Set “Warn me at” on products to see them here.</p>}
        <span className="small mut">Set each product's supplier and usual order quantity in Settings → Products.</span>
      </section>

      <section style={{ display: 'grid', gap: 8 }}>
        <h3>Purchase orders</h3>
        {pos.map((po) => {
          const sup = sups.find((s) => s.id === po.supplier_id);
          return (
            <div className="card" key={po.id}>
              <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>PO #{po.po_no} · {supName(po.supplier_id)}</b><span className={'tag ' + (po.status === 'received' ? 'ok' : po.status === 'cancelled' ? 'due' : '')}>{po.status === 'open' ? 'Waiting' : po.status === 'received' ? 'Received' : 'Cancelled'}</span></div>
              <span className="small mut">{dstr(po.created_at)} · {po.items.map((i) => `${i.name} × ${fmtQty(i.qty)}`).join(', ')}</span>
              {po.status === 'open' && <div className="chips">
                {sup?.phone && <a className="chip" href={waLink(sup.phone, poText(store, po))} target="_blank" rel="noopener">Send again</a>}
                {can('settings') && <button className="chip" onClick={() => nav(`/stock/purchase/new?po=${po.id}`)}>Goods arrived</button>}
                {can('settings') && <button className="chip" onClick={() => setStatus(po, 'cancelled')}>Cancel</button>}
              </div>}
            </div>
          );
        })}
        {!pos.length && <p className="empty">No purchase orders yet.</p>}
      </section>

      <section style={{ display: 'grid', gap: 8 }}>
        <h3>We owe suppliers</h3>
        {Object.entries(dueBy).map(([sid, list]) => {
          const old = Math.round((Date.now() - new Date(list[0].bought_on)) / 864e5);
          return (
            <div className="card" key={sid}>
              <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{supName(sid)}</b><b>{inr(list.reduce((a, x) => a + +x.total, 0))}</b></div>
              <span className="small" style={{ color: old > 30 ? 'var(--warn)' : undefined }}>{list.length} unpaid bill{list.length === 1 ? '' : 's'} · oldest {old} days ago</span>
              <div className="chips">{list.map((x) => <Link key={x.id} className="chip" to={`/stock/purchase/${x.id}`}>{x.invoice_no || dstr(x.bought_on)} · {inr(x.total)}</Link>)}</div>
            </div>
          );
        })}
        {!dues.length && <p className="empty">Nothing owed to suppliers.</p>}
      </section>
    </>
  );
}
