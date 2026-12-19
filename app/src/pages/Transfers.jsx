import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { dstr, tstr } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';
import { fmtQty } from '../lib/pickers.jsx';

export default function Transfers() { return <><Back title="Stock transfers" /><Locked id="transfers"><TransfersInner /></Locked></>; }

// Move goods from this branch to another one.
function TransfersInner() {
  const { store, stores } = useSession();
  const others = (stores || []).filter((x) => x.id !== store.id && ['owner', 'manager'].includes(x.role));
  const [to, setTo] = useState(others[0]?.id || '');
  const [prods, setProds] = useState(null);
  const [q, setQ] = useState('');
  const [n, setN] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState([]);
  const load = () => {
    fetchAll(() => supabase.from('products').select('id,name,stock,unit').eq('store_id', store.id).eq('active', true).not('stock', 'is', null).gt('stock', 0).order('name')).then(setProds);
    supabase.from('stock_transfers').select('*').or(`from_store.eq.${store.id},to_store.eq.${store.id}`).order('created_at', { ascending: false }).limit(30).then(({ data }) => setHist(data || []));
  };
  useEffect(() => { load(); }, [store.id]);
  const name = (id) => (stores || []).find((x) => x.id === id)?.name || 'another branch';
  if (!others.length) return <p className="mut">You need a second branch to move stock. Add one in Branches.</p>;
  async function go(e) {
    e.preventDefault();
    const items = Object.entries(n).filter(([, v]) => +v > 0).map(([product_id, v]) => ({ product_id, qty: +v }));
    if (!items.length) { toast('Enter how many to send'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('transfer_stock', { p_from: store.id, p_to: to, p_items: items, p_note: note });
    setBusy(false);
    if (error) { toast(friendly(error)); return; }
    toast(`Sent to ${name(to)}`); setN({}); setNote(''); load();
  }
  const ql = q.trim().toLowerCase();
  return (
    <>
      <form className="card" onSubmit={go}>
        <label>Send to<select value={to} onChange={(e) => setTo(e.target.value)}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}{x.city ? ` (${x.city})` : ''}</option>)}</select></label>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />
        {!prods ? <Loading /> : <div className="list" style={{ maxHeight: 360, overflowY: 'auto' }}>
          {prods.filter((p) => !ql || p.name.toLowerCase().includes(ql)).slice(0, 200).map((p) => (
            <div className="item" key={p.id} style={{ cursor: 'default' }}>
              <div className="grow">{p.name}<div className="small mut">{fmtQty(p.stock)} {p.unit} here</div></div>
              <input aria-label={`How many ${p.name} to send`} type="number" min="0" max={p.stock} step="any" inputMode="decimal" value={n[p.id] || ''} onChange={(e) => setN({ ...n, [p.id]: e.target.value })} placeholder="0" style={{ width: 80 }} />
            </div>
          ))}
        </div>}
        <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. sent with Raju by auto" maxLength={200} /></label>
        <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send stock'}</button>
        <span className="small mut">Stock goes down here and up there straight away. A product missing in the other branch is added there with the same price.</span>
      </form>
      <h3>Transfers</h3>
      {hist.map((t) => (
        <div className="card" key={t.id}>
          <b>{t.from_store === store.id ? `Sent to ${name(t.to_store)}` : `Received from ${name(t.from_store)}`}</b>
          <span className="small mut">{dstr(t.created_at)}, {tstr(t.created_at)} · {t.by_name}{t.note ? ` · ${t.note}` : ''}</span>
          <span className="small">{t.items.map((i) => `${i.name} × ${fmtQty(i.qty)}`).join(', ')}</span>
        </div>
      ))}
      {!hist.length && <p className="empty">No transfers yet.</p>}
    </>
  );
}
