import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, tstr, localDate, GST_RATES } from '../lib/format.js';
import { Back, Confirm, Loading } from '../lib/ui.jsx';
import { fetchAll } from '../lib/data.js';
import Scanner from '../lib/Scanner.jsx';
import { useAddons } from '../lib/addons.jsx';

const n = (x) => +(+x).toFixed(3);
const isLow = (p) => p.low_at != null && +p.stock <= +p.low_at;

export default function Stock() {
  const { store, can } = useSession();
  const mgr = can('settings');
  const [tab, setTab] = useState('stock');
  return (
    <>
      <Back title="Stock" />
      {mgr && <div className="seg">{[['stock', 'Stock'], ['buy', 'Purchases'], ['sup', 'Suppliers']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>}
      {tab === 'stock' && <StockList store={store} mgr={mgr} />}
      {tab === 'buy' && <Purchases store={store} />}
      {tab === 'sup' && <Suppliers store={store} />}
    </>
  );
}

function StockList({ store, mgr }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [untracked, setUntracked] = useState(0);
  useEffect(() => {
    supabase.from('products').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data }) => {
      const all = data || [];
      setList(all.filter((p) => p.stock != null).sort((a, b) => (isLow(b) - isLow(a)) || a.name.localeCompare(b.name)));
      setUntracked(all.filter((p) => p.stock == null).length);
    });
  }, [store.id]);
  if (!list) return <Loading />;
  const ql = q.trim().toLowerCase();
  const shown = list.filter((p) => !ql || p.name.toLowerCase().includes(ql) || (p.barcode || '') === ql);
  const low = list.filter(isLow).length;
  const value = list.reduce((a, p) => a + Math.max(0, +p.stock) * (p.cost != null ? +p.cost : 0), 0);
  return (
    <>
      <div className="kpis">
        <div className="kpi"><span>Items counted</span><b>{list.length}</b></div>
        <div className="kpi"><span>Running low</span><b style={{ color: low ? 'var(--warn)' : undefined }}>{low}</b></div>
        {mgr && <div className="kpi"><span>Stock value at cost</span><b>{inr(value)}</b></div>}
      </div>
      {mgr && <Link className="btn" to="/stock/purchase/new">Record goods bought</Link>}
      <div className="tools">
        <Link className="btn ghost" to="/reorder">Reorder and suppliers{low ? ` (${low} low)` : ''}</Link>
        {mgr && <Link className="btn ghost" to="/labels">Print labels</Link>}
        {mgr && <Link className="btn ghost" to="/products/import">Add products from Excel</Link>}
      </div>
      {(store.packs || []).includes('expiry') && <Link className="btn ghost" to="/expiring">Expiring soon</Link>}
      {list.length > 8 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search stock" />}
      <div className="list">
        {shown.map((p) => (
          <Link className="item" key={p.id} to={`/stock/item/${p.id}`}>
            <div className="grow">{p.name}<div className="small mut">{p.low_at != null ? `Warn at ${+p.low_at}` : 'No warning level'}</div></div>
            {isLow(p) && <span className="tag due">{+p.stock <= 0 ? 'Out' : 'Low'}</span>}
            <b>{n(p.stock)} {p.unit}</b>
          </Link>
        ))}
        {!list.length && <p className="empty">No products are being counted yet.</p>}
      </div>
      {untracked > 0 && <p className="small mut" style={{ margin: 0 }}>{untracked} product{untracked === 1 ? ' isn\'t' : 's aren\'t'} counted. {mgr ? <>To count one, open it in <Link to="/settings">Settings → Products</Link> and tick “Keep count of stock”, or record a purchase of it.</> : 'Ask the owner to turn on counting for them.'}</p>}
    </>
  );
}

export function StockItem() {
  const { id } = useParams();
  const { can } = useSession();
  const [p, setP] = useState(null);
  const [moves, setMoves] = useState([]);
  const [count, setCount] = useState('');
  async function load() {
    const [{ data: pr }, { data: mv }] = await Promise.all([
      supabase.from('products').select('*').eq('id', id).maybeSingle(),
      supabase.from('stock_moves').select('*, bill:bills(bill_no)').eq('product_id', id).order('created_at', { ascending: false }).limit(60),
    ]);
    setP(pr); setMoves(mv || []);
  }
  useEffect(() => { load(); }, [id]);
  async function saveCount(e) {
    e.preventDefault();
    const { error } = await supabase.from('products').update({ stock: +count }).eq('id', id);
    if (error) toast(friendly(error)); else { toast('Stock count saved'); setCount(''); load(); }
  }
  if (!p) return <><Back title="Stock" /><Loading /></>;
  const label = { sale: 'Sold', return: 'Back from bill', purchase: 'Bought', count: 'Counted' };
  return (
    <>
      <Back title={p.name} />
      <div className="card">
        <div className="small mut">In stock now</div>
        <div className="big" style={{ color: isLow(p) ? 'var(--warn)' : undefined }}>{p.stock == null ? 'Not counted' : `${n(p.stock)} ${p.unit}`}</div>
        {p.low_at != null && <div className="small mut">You're warned at {+p.low_at}.</div>}
      </div>
      {can('settings') && p.stock != null && (
        <form className="card" onSubmit={saveCount}>
          <h3>Count the shelf</h3>
          <p className="small mut" style={{ margin: 0 }}>Enter how many you actually have. The difference is recorded.</p>
          <div className="row" style={{ gap: 8 }}>
            <input value={count} onChange={(e) => setCount(e.target.value)} type="number" step="any" inputMode="decimal" required aria-label="Counted stock" style={{ flex: 1 }} />
            <button className="btn">Save count</button>
          </div>
        </form>
      )}
      <section>
        <h3>History</h3>
        <div className="list">
          {moves.map((m) => (
            <div className="item" key={m.id} style={{ cursor: 'default' }}>
              <div className="grow">{label[m.kind]}{m.bill ? ` · bill #${m.bill.bill_no}` : ''}<div className="small mut">{dstr(m.created_at)} {tstr(m.created_at)}{m.by_name ? ` · ${m.by_name}` : ''}</div></div>
              <b style={{ color: +m.qty < 0 ? 'var(--acc)' : 'var(--good)' }}>{+m.qty > 0 ? '+' : ''}{n(m.qty)}</b>
            </div>
          ))}
          {!moves.length && <p className="empty">No stock changes yet.</p>}
        </div>
      </section>
    </>
  );
}

function Purchases({ store }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    supabase.from('purchases').select('*, supplier:suppliers(name)').eq('store_id', store.id).order('bought_on', { ascending: false }).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setList(data || []));
  }, [store.id]);
  if (!list) return <Loading />;
  const unpaid = list.filter((x) => !x.paid_at).reduce((a, x) => a + +x.total, 0);
  return (
    <>
      <Link className="btn" to="/stock/purchase/new">Record goods bought</Link>
      {unpaid > 0 && <p className="note">You owe suppliers {inr(unpaid)} on unpaid purchases.</p>}
      <div className="list">
        {list.map((x) => (
          <Link className="item" key={x.id} to={`/stock/purchase/${x.id}`}>
            <div className="grow">{x.supplier?.name || 'No supplier'}<div className="small mut">{dstr(x.bought_on)}{x.invoice_no ? ` · invoice ${x.invoice_no}` : ''} · GST {inr(x.gst_total)}</div></div>
            {!x.paid_at && <span className="tag due">Unpaid</span>}
            <b>{inr(x.total)}</b>
          </Link>
        ))}
        {!list.length && <p className="empty">No purchases recorded yet.</p>}
      </div>
    </>
  );
}

function Suppliers({ store }) {
  const [list, setList] = useState(null);
  const [f, setF] = useState({ name: '', phone: '', gstin: '' });
  async function load() {
    const [{ data: s }, { data: p }] = await Promise.all([
      supabase.from('suppliers').select('*').eq('store_id', store.id).order('name'),
      supabase.from('purchases').select('supplier_id,total,paid_at').eq('store_id', store.id).is('paid_at', null),
    ]);
    const due = {}; for (const x of p || []) due[x.supplier_id] = (due[x.supplier_id] || 0) + +x.total;
    setList((s || []).map((x) => ({ ...x, due: due[x.id] || 0 })));
  }
  useEffect(() => { load(); }, [store.id]);
  async function add(e) {
    e.preventDefault();
    const gst = f.gstin.trim().toUpperCase();
    if (gst && !/^[0-9A-Z]{15}$/.test(gst)) { toast('A GSTIN has 15 letters and digits.'); return; }
    const { error } = await supabase.from('suppliers').insert({ store_id: store.id, name: f.name.trim(), phone: tenDigits(f.phone), gstin: gst });
    if (error) toast(friendly(error)); else { setF({ name: '', phone: '', gstin: '' }); load(); }
  }
  if (!list) return <Loading />;
  return (
    <>
      <div className="list">
        {list.map((s) => (
          <div className="item" key={s.id} style={{ cursor: 'default' }}>
            <div className="grow">{s.name}<div className="small mut">{[s.phone, s.gstin && 'GSTIN ' + s.gstin].filter(Boolean).join(' · ') || '—'}</div></div>
            {s.due > 0 && <span className="tag due">{inr(s.due)} to pay</span>}
            {s.phone && <a className="chip" href={`tel:${s.phone}`}>Call</a>}
          </div>
        ))}
        {!list.length && <p className="empty">No suppliers yet. They're also added when you record a purchase.</p>}
      </div>
      <form className="card" onSubmit={add}>
        <h3>Add a supplier</h3>
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} /></label>
        <div className="grid2">
          <label>Mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" /></label>
          <label>GSTIN<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value })} maxLength={15} /></label>
        </div>
        <button className="btn ghost">Save supplier</button>
      </form>
    </>
  );
}

export function NewPurchase() {
  const { store, user, me } = useSession();
  const nav = useNavigate();
  const [products, setProducts] = useState(null);
  const [sups, setSups] = useState([]);
  const [sup, setSup] = useState('');
  const [newSup, setNewSup] = useState('');
  const [inv, setInv] = useState('');
  const [day, setDay] = useState(localDate());
  const [items, setItems] = useState([]);
  const [pick, setPick] = useState('');
  const [paid, setPaid] = useState('Cash');
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const [qs] = useSearchParams();
  const poId = qs.get('po');
  // Goods arrived for a purchase order: start from what was ordered
  useEffect(() => {
    if (!poId || !products) return;
    supabase.from('purchase_orders').select('*').eq('id', poId).maybeSingle().then(({ data }) => {
      if (!data) return;
      if (data.supplier_id) setSup(data.supplier_id);
      setItems(data.items.map((i) => { const p = products.find((x) => x.id === i.product_id); return { pid: p?.id || '', name: p?.name || i.name, qty: String(i.qty), cost: i.cost != null ? String(i.cost) : p?.cost != null ? String(+p.cost) : '', gst: String(p ? +p.gst_rate : 5) }; }));
    });
  }, [poId, !!products]);
  useEffect(() => {
    fetchAll(() => supabase.from('products').select('*').eq('store_id', store.id).eq('active', true).order('name')).then(setProducts);
    supabase.from('suppliers').select('id,name').eq('store_id', store.id).order('name').then(({ data }) => setSups(data || []));
  }, [store.id]);

  const addP = (p) => setItems((l) => l.some((i) => i.pid === p.id) ? l : [...l, { pid: p.id, name: p.name, qty: '', cost: p.cost != null ? String(+p.cost) : '', gst: String(+p.gst_rate) }]);
  const setI = (k, key, v) => setItems((l) => l.map((i, j) => (j === k ? { ...i, [key]: v } : i)));
  function onPick(v) {
    setPick('');
    if (v === '__new') { setItems((l) => [...l, { pid: '', name: '', qty: '', cost: '', gst: '5' }]); return; }
    const p = products.find((x) => x.id === v); if (p) addP(p);
  }
  function onScan(c) {
    const p = products.find((x) => x.barcode === c);
    if (!p) return { ok: false, text: `Not found: ${c}` };
    const had = items.some((i) => i.pid === p.id);
    addP(p);
    return { ok: true, text: had ? `${p.name} is already in the list: change its quantity there` : `✓ ${p.name} added` };
  }
  // Photo of the supplier's bill -> items filled in (needs the read-bill function in Supabase)
  const [reading, setReading] = useState(false);
  const addons = useAddons();
  async function readPhoto(e) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setReading(true); setErr('');
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file isn\'t a photo')); i.src = URL.createObjectURL(file); });
      const k = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const b64 = c.toDataURL('image/jpeg', 0.85).split(',')[1];
      const { data, error } = await supabase.functions.invoke('read-bill', { body: { store_id: store.id, image: b64, media_type: 'image/jpeg' } });
      if (error) { let m = error.message; try { const j = await error.context.json(); if (j?.error) m = j.error; } catch { /* keep */ } throw new Error(/Failed to send|not found|404/i.test(m) ? 'Reading bills from photos isn\'t set up yet.' : m); }
      const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const lines = (data.items || []).map((i) => {
        const p = products.find((x) => norm(x.name) === norm(i.name)) || products.find((x) => norm(i.name).includes(norm(x.name)) && norm(x.name).length > 3);
        return { pid: p?.id || '', name: p ? p.name : i.name, qty: String(i.qty), cost: String(i.cost), gst: String(i.gst_rate), batch: i.batch, expiry: i.expiry };
      });
      setItems((l) => [...l, ...lines]);
      if (data.invoice_no && !inv) setInv(data.invoice_no);
      if (data.date && data.date <= localDate()) setDay(data.date);
      if (data.supplier && !sup) { const m = sups.find((x) => norm(x.name) === norm(data.supplier)); if (m) setSup(m.id); else { setSup('__new'); setNewSup(data.supplier); } }
      toast(`${lines.length} items read. Please check each line before saving.`);
    } catch (x) { setErr(x.message); }
    setReading(false);
  }
  const t = useMemo(() => items.reduce((a, i) => {
    const v = (+i.qty || 0) * (+i.cost || 0);
    return { total: a.total + v, gst: a.gst + (v * +i.gst) / (100 + +i.gst) };
  }, { total: 0, gst: 0 }), [items]);

  async function save() {
    setErr('');
    const bad = items.find((i) => !i.name.trim() || !(+i.qty > 0) || i.cost === '' || +i.cost < 0);
    if (!items.length || bad) { setErr('Each item needs a name, a quantity and a cost.'); return; }
    setBusy(true);
    const { data: id, error } = await supabase.rpc('create_purchase', {
      p_store: store.id,
      p_items: items.map((i) => ({ product_id: i.pid || '', name: i.name.trim(), qty: +i.qty, cost: +i.cost, gst_rate: +i.gst, batch: (i.batch || '').trim(), expiry: i.expiry || '' })),
      p_supplier: sup && sup !== '__new' ? sup : null, p_supplier_name: sup === '__new' ? newSup.trim() || null : null,
      p_invoice: inv.trim(), p_date: day, p_paid: paid !== 'No',
    });
    if (error) { setBusy(false); setErr(friendly(error)); return; }
    if (paid === 'Cash') {
      const sname = sup === '__new' ? newSup.trim() : sups.find((s) => s.id === sup)?.name || '';
      await supabase.from('expenses').insert({ store_id: store.id, spent_on: day, amount: +t.total.toFixed(2), category: 'Stock purchase', note: [sname, inv && 'invoice ' + inv].filter(Boolean).join(', ').slice(0, 120), paid_via: 'Cash', created_by: user.id, created_by_name: me?.name || '' })
        .then(({ error: e2 }) => e2 && toast('Purchase saved, but it couldn\'t go in the cash book: ' + friendly(e2)));
    }
    if (poId) await supabase.from('purchase_orders').update({ status: 'received', purchase_id: id }).eq('id', poId);
    setBusy(false);
    toast('Purchase saved and stock added');
    nav(`/stock/purchase/${id}`, { replace: true });
  }

  if (!products) return <><Back title="Goods bought" /><Loading /></>;
  return (
    <>
      <Back title="Goods bought" />
      {scan && <Scanner keepOpen title="Scan items" onCode={onScan} onClose={() => setScan(false)} />}
      <div className="grid2">
        <label>Supplier
          <select value={sup} onChange={(e) => setSup(e.target.value)}>
            <option value="">No supplier</option>
            {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="__new">+ New supplier</option>
          </select>
        </label>
        {sup === '__new' && <label>New supplier's name<input value={newSup} onChange={(e) => setNewSup(e.target.value)} maxLength={80} /></label>}
        <label>Their invoice number<input value={inv} onChange={(e) => setInv(e.target.value)} maxLength={40} placeholder="Optional" /></label>
        <label>Date<input type="date" value={day} max={localDate()} onChange={(e) => setDay(e.target.value)} /></label>
      </div>
      <section style={{ display: 'grid', gap: 8 }}>
        <h3>Items</h3>
        {items.map((i, k) => (
          <div className="card" key={k} style={{ gap: 8, padding: 12 }}>
            {i.pid ? <b>{i.name}</b> : <input value={i.name} onChange={(e) => setI(k, 'name', e.target.value)} placeholder="Item name" aria-label="Item name" />}
            <div className="row3" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr)) auto' }}>
              <input value={i.qty} onChange={(e) => setI(k, 'qty', e.target.value)} type="number" step="any" min="0" inputMode="decimal" placeholder="Qty" aria-label="Quantity" />
              <input value={i.cost} onChange={(e) => setI(k, 'cost', e.target.value)} type="number" step="0.01" min="0" inputMode="decimal" placeholder="Cost each" aria-label="Cost each, incl. GST" />
              <select value={i.gst} onChange={(e) => setI(k, 'gst', e.target.value)} aria-label="GST rate">{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select>
              <button className="chip" onClick={() => setItems((l) => l.filter((_, j) => j !== k))} aria-label={`Remove ${i.name || 'item'}`}>✕</button>
            </div>
            {(store.packs || []).includes('expiry') && <div className="grid2">
              <input value={i.batch || ''} onChange={(e) => setI(k, 'batch', e.target.value)} placeholder="Batch no" aria-label="Batch number" maxLength={30} />
              <label className="small mut" style={{ gap: 2 }}>Expiry<input type="date" value={i.expiry || ''} onChange={(e) => setI(k, 'expiry', e.target.value)} aria-label="Expiry date" /></label>
            </div>}
            {(+i.qty > 0 && +i.cost >= 0) && <span className="small mut">{inr(+i.qty * +i.cost)}{!i.pid ? ' · not one of your products, so no stock is added' : ''}</span>}
          </div>
        ))}
        <div className="row" style={{ gap: 8 }}>
          <select value={pick} onChange={(e) => onPick(e.target.value)} aria-label="Add an item" style={{ flex: 1 }}>
            <option value="">+ Add an item…</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="__new">Something else (not a product)</option>
          </select>
          <button className="btn ghost fixed" onClick={() => setScan(true)}>Scan</button>
        </div>
        {addons.has('photo_bills') && <label className="btn ghost" style={{ cursor: 'pointer' }}>{reading ? 'Reading the bill…' : 'Fill from a photo of the bill'}<input type="file" accept="image/*" capture="environment" onChange={readPhoto} disabled={reading} style={{ display: 'none' }} /></label>}
        <p className="small mut" style={{ margin: 0 }}>Enter the cost of one unit including GST, as on the supplier's bill.</p>
      </section>
      <div style={{ display: 'grid', gap: 4 }}>
        <span className="small mut">Paid?</span>
        <div className="seg">{[['Cash', 'Paid in cash'], ['Other', 'Paid by UPI/bank'], ['No', 'Not paid yet']].map(([k, l]) => <button key={k} className={paid === k ? 'on' : ''} onClick={() => setPaid(k)}>{l}</button>)}</div>
        {paid === 'Cash' && <span className="small mut">It'll also go in the cash book as a stock purchase expense.</span>}
      </div>
      {err && <p className="err">{err}</p>}
      <div className="total">
        <div><div className="small mut">incl. GST {inr(t.gst)}</div><div className="big">{inr(t.total)}</div></div>
        <button className="btn" onClick={save} disabled={busy || !items.length}>{busy ? 'Saving…' : 'Save purchase'}</button>
      </div>
    </>
  );
}

export function PurchaseView() {
  const { id } = useParams();
  const nav = useNavigate();
  const [x, setX] = useState(null);
  const [del, setDel] = useState(false);
  const load = () => supabase.from('purchases').select('*, supplier:suppliers(name,phone,gstin), purchase_items(*)').eq('id', id).maybeSingle().then(({ data }) => setX(data || false));
  useEffect(() => { load(); }, [id]);
  async function paid() {
    const { error } = await supabase.rpc('mark_purchase_paid', { p_purchase: id });
    if (error) toast(friendly(error)); else load();
  }
  async function remove() {
    const { error } = await supabase.rpc('delete_purchase', { p_purchase: id });
    if (error) { toast(friendly(error)); setDel(false); return; }
    toast('Purchase deleted and its stock taken back out'); nav('/stock', { replace: true });
  }
  if (x === null) return <><Back title="Purchase" /><Loading /></>;
  if (!x) return <><Back title="Purchase" /><p className="empty">Not found.</p></>;
  return (
    <>
      <Back title="Purchase" />
      <div className="card rcpt">
        <b>{x.supplier?.name || 'No supplier'}</b>
        <div className="small mut">{dstr(x.bought_on)}{x.invoice_no ? ` · invoice ${x.invoice_no}` : ''}{x.supplier?.gstin ? ` · GSTIN ${x.supplier.gstin}` : ''}</div>
        {x.purchase_items.map((i) => <div className="bx" key={i.id}><span>{i.name} × {+i.qty}</span><span>{inr(i.qty * i.cost)}</span></div>)}
        <div className="bx"><b>Total</b><b>{inr(x.total)}</b></div>
        <div className="small mut">Includes GST {inr(x.gst_total)} · recorded by {x.created_by_name}</div>
        <div>{x.paid_at ? <span className="tag ok">Paid {dstr(x.paid_at)}</span> : <span className="tag due">Not paid yet</span>}</div>
      </div>
      <div className="row">
        {!x.paid_at && <button className="btn" onClick={paid}>Mark as paid</button>}
        <button className="btn danger" onClick={() => setDel(true)}>Delete</button>
      </div>
      {del && <Confirm text="Delete this purchase? Its items are taken back out of stock. A cash book entry, if any, stays: delete that in the cash book." yes="Delete purchase" onYes={remove} onNo={() => setDel(false)} />}
    </>
  );
}
