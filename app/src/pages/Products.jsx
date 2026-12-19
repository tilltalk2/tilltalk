import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { toast } from '../lib/session.jsx';
import { inr, GST_RATES } from '../lib/format.js';
import Scanner from '../lib/Scanner.jsx';
import { useAddons } from '../lib/addons.jsx';

const blank = { name: '', price: '', cost: '', gst: '5', hsn: '', barcode: '', unit: '', track: false, stock: '', low: '', group: '', variant: '', loose: false, online: true, multi: false, sizes: '', colours: '', ws: '', wm: '', serial: false, sup: '', rq: '' };
const fmt = (n) => (n == null ? '' : String(+n));

// Products and prices, with barcode, HSN and stock tracking (Settings).
export default function Products({ storeId }) {
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);     // null, 'new' or a product
  const [q, setQ] = useState('');
  const load = () => supabase.from('products').select('*').eq('store_id', storeId).eq('active', true).order('name').then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [storeId]);

  async function remove(p) {
    const { error } = await supabase.from('products').update({ active: false }).eq('id', p.id);
    if (error) toast(friendly(error)); else { setEdit(null); load(); }
  }
  const ql = q.trim().toLowerCase();
  const shown = list.filter((p) => !ql || p.name.toLowerCase().includes(ql) || (p.barcode || '').includes(ql));

  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'center' }}>
        <h3 style={{ flex: 1 }}>Products and prices</h3>
        <button className="btn ghost" onClick={() => setEdit('new')}>Add product</button>
      </div>
      {list.length > 8 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />}
      <BulkPrice shown={shown} onDone={load} filtered={!!ql} />
      <div className="list">
        {shown.map((p) => (
          <button className="item" key={p.id} onClick={() => setEdit(p)} style={{ textAlign: 'left', width: '100%', background: 'none', border: 0, color: 'inherit', font: 'inherit' }}>
            <div className="grow">{p.name}
              <div className="small mut">
                {p.cost != null ? 'Cost ' + inr(p.cost) + ' · ' : ''}GST {+p.gst_rate}%{p.hsn ? ' · HSN ' + p.hsn : ''}{p.barcode ? ' · barcode' : ''}
                {p.stock != null && <> · <span style={{ color: p.low_at != null && +p.stock <= +p.low_at ? 'var(--warn)' : undefined }}>{+p.stock} {p.unit || 'in stock'}</span></>}
              </div>
            </div>
            <b>{inr(p.price)}</b>
          </button>
        ))}
        {!list.length && <p className="empty">No products yet.</p>}
      </div>
      <span className="small mut">Prices include GST. Since September 2025 the main GST rates are 0%, 5%, 18% and 40% (3% for gold). Check the right rate and HSN code for each item with your accountant.</span>
      {edit && <ProductForm storeId={storeId} p={edit === 'new' ? null : edit} onDone={() => { setEdit(null); load(); }} onRemove={remove} onClose={() => setEdit(null)} all={list} />}
    </section>
  );
}

function ProductForm({ storeId, p, onDone, onRemove, onClose, all }) {
  const addons = useAddons();
  const [sups, setSups] = useState([]);
  useEffect(() => { supabase.from('suppliers').select('id,name').eq('store_id', storeId).order('name').then(({ data }) => setSups(data || [])); }, [storeId]);
  const [f, setF] = useState(p ? {
    name: p.name, price: fmt(p.price), cost: fmt(p.cost), gst: String(+p.gst_rate), hsn: p.hsn || '', barcode: p.barcode || '', unit: p.unit || '',
    track: p.stock != null, stock: fmt(p.stock), low: fmt(p.low_at),
    group: p.group_name || '', variant: p.variant || '', loose: !!p.loose, online: p.online !== false,
    ws: fmt(p.wholesale_price), wm: p.warranty_months ? String(p.warranty_months) : '', serial: !!p.track_serial, sup: p.supplier_id || '', rq: fmt(p.reorder_qty),
  } : blank);
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault(); setErr('');
    const code = f.barcode.trim();
    if (code && all.some((x) => x.barcode === code && x.id !== p?.id)) { setErr('Another product already has this barcode.'); return; }
    if (f.hsn && !/^\d{4,8}$/.test(f.hsn.trim())) { setErr('HSN codes are 4 to 8 digits.'); return; }
    const row = {
      name: f.name.trim(), price: +f.price, cost: f.cost === '' ? null : +f.cost, gst_rate: +f.gst,
      hsn: f.hsn.trim(), barcode: code || null, unit: f.unit.trim(),
      stock: f.track ? +f.stock || 0 : null, low_at: f.track && f.low !== '' ? +f.low : null,
    };
    if (p && p.stock != null && f.track && +f.stock === +p.stock) delete row.stock;   // unchanged: don't overwrite sales made meanwhile
    Object.assign(row, { group_name: f.group.trim(), variant: f.variant.trim(), loose: f.loose, online: f.online,
      wholesale_price: f.ws === '' ? null : +f.ws, warranty_months: f.wm ? Math.min(120, Math.max(1, Math.round(+f.wm))) : null, track_serial: f.serial,
      supplier_id: f.sup || null, reorder_qty: f.rq === '' ? null : +f.rq });
    if (f.loose && !row.unit) row.unit = 'kg';
    // New product in sizes and/or colours: one product per combination, grouped together
    if (!p && f.multi) {
      const sz = f.sizes.split(',').map((x) => x.trim()).filter(Boolean), cl = f.colours.split(',').map((x) => x.trim()).filter(Boolean);
      const combos = (sz.length ? sz : ['']).flatMap((a) => (cl.length ? cl : ['']).map((b) => [a, b].filter(Boolean).join(' · '))).filter(Boolean);
      if (!combos.length) { setErr('Enter at least one size or colour.'); return; }
      if (combos.length > 60) { setErr('That makes more than 60 options. Add fewer sizes or colours.'); return; }
      const rows = combos.map((v) => ({ ...row, store_id: storeId, name: `${row.name} ${v}`, group_name: row.name, variant: v, barcode: null, stock: f.track ? 0 : null }));
      setBusy(true);
      const { error } = await supabase.from('products').insert(rows);
      setBusy(false);
      if (error) { setErr(friendly(error)); return; }
      toast(`${rows.length} options added. Tap each one to add its barcode and stock.`);
      onDone();
      return;
    }
    setBusy(true);
    const { error } = p ? await supabase.from('products').update(row).eq('id', p.id) : await supabase.from('products').insert({ ...row, store_id: storeId });
    setBusy(false);
    if (error) { setErr(friendly(error)); return; }
    toast(p ? 'Product updated' : 'Product added');
    onDone();
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={p ? 'Edit product' : 'Add product'}>
      <form className="card" onSubmit={save} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3>{p ? 'Edit product' : 'Add product'}</h3>
        <label>Name<input value={f.name} onChange={set('name')} required maxLength={80} /></label>
        <div className="grid2">
          <label>Price incl. GST (₹)<input value={f.price} onChange={set('price')} type="number" step="0.01" min="0" inputMode="decimal" required /></label>
          <label>Cost price (₹, optional)<input value={f.cost} onChange={set('cost')} type="number" step="0.01" min="0" inputMode="decimal" /></label>
          <label>GST rate<select value={f.gst} onChange={set('gst')}>{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select></label>
          <label>HSN code<input value={f.hsn} onChange={set('hsn')} inputMode="numeric" placeholder="Optional" maxLength={8} /></label>
        </div>
        <label>Barcode
          <div className="row" style={{ gap: 8 }}>
            <input value={f.barcode} onChange={set('barcode')} placeholder="Scan or type" style={{ flex: 1 }} autoComplete="off" />
            <button type="button" className="btn ghost fixed" onClick={() => setScan(true)}>Scan</button>
          </div>
        </label>
        {!p && <label className="sw"><input type="checkbox" checked={f.multi} onChange={set('multi')} /> Comes in sizes or colours</label>}
        {!p && f.multi && <div className="grid2">
          <label>Sizes (comma separated)<input value={f.sizes} onChange={set('sizes')} placeholder="S, M, L, XL" /></label>
          <label>Colours (comma separated)<input value={f.colours} onChange={set('colours')} placeholder="Red, Blue" /></label>
        </div>}
        {p && (p.group_name || f.group) && <div className="grid2">
          <label>Group<input value={f.group} onChange={set('group')} maxLength={80} /></label>
          <label>Size / colour<input value={f.variant} onChange={set('variant')} maxLength={40} /></label>
        </div>}
        <label className="sw"><input type="checkbox" checked={f.loose} onChange={set('loose')} /> Sold loose by weight or length (price is per kg, litre or metre)</label>
        {f.loose && !f.track && <label>Unit<select value={f.unit || 'kg'} onChange={set('unit')}><option>kg</option><option>g</option><option>l</option><option>ml</option><option>m</option></select></label>}
        <label className="sw"><input type="checkbox" checked={f.online} onChange={set('online')} /> Show on my online shop page</label>
        <div className="grid2">
          {addons.has('wholesale') && <label>Wholesale price (₹)<input value={f.ws} onChange={set('ws')} type="number" step="0.01" min="0" inputMode="decimal" placeholder="Optional" /></label>}
          {addons.has('warranty') && <label>Warranty (months)<input value={f.wm} onChange={set('wm')} type="number" min="1" max="120" inputMode="numeric" placeholder="None" /></label>}
          <label>Supplier<select value={f.sup} onChange={set('sup')}><option value="">None</option>{sups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          {f.track && <label>Usual order quantity<input value={f.rq} onChange={set('rq')} type="number" step="any" min="0" inputMode="decimal" placeholder="For the reorder list" /></label>}
        </div>
        {addons.has('warranty') && <label className="sw"><input type="checkbox" checked={f.serial} onChange={set('serial')} /> Ask for serial / IMEI when selling</label>}
        <label className="sw">
          <input type="checkbox" checked={f.track} onChange={set('track')} /> Keep count of stock
        </label>
        {f.track && <div className="grid2">
          <label>{p?.stock != null ? 'In stock now' : 'Stock you have now'}<input value={f.stock} onChange={set('stock')} type="number" step="any" inputMode="decimal" /></label>
          <label>Warn me at<input value={f.low} onChange={set('low')} type="number" step="any" min="0" inputMode="decimal" placeholder="e.g. 5" /></label>
          <label>Unit<input value={f.unit} onChange={set('unit')} placeholder="pcs, kg, packs" maxLength={12} /></label>
        </div>}
        {f.track && <p className="small mut" style={{ margin: 0 }}>Sales take stock out automatically; purchases you record in Stock add it back.</p>}
        {err && <p className="err">{err}</p>}
        <div className="row">
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
          {p && <button type="button" className="btn danger" onClick={() => onRemove(p)}>Remove</button>}
        </div>
        {scan && <Scanner onCode={(c) => setF((x) => ({ ...x, barcode: c }))} onClose={() => setScan(false)} />}
      </form>
    </div>
  );
}

// Raise or lower prices of all shown products by a percentage.
function BulkPrice({ shown, onDone, filtered }) {
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState('');
  const [busy, setBusy] = useState(false);
  if (!shown.length) return null;
  if (!open) return <button className="chip" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Change prices {filtered ? `of these ${shown.length}` : 'of all'}</button>;
  async function go(e) {
    e.preventDefault();
    const k = 1 + (+pct || 0) / 100;
    if (!(+pct) || k <= 0) return;
    if (!confirm(`${+pct > 0 ? 'Raise' : 'Lower'} the price of ${shown.length} products by ${Math.abs(+pct)}%?`)) return;
    setBusy(true);
    let fail = 0;
    for (const p of shown) {
      const { error } = await supabase.from('products').update({ price: Math.round(+p.price * k), ...(p.wholesale_price != null ? { wholesale_price: Math.round(+p.wholesale_price * k) } : {}) }).eq('id', p.id);
      if (error) fail++;
    }
    setBusy(false); setOpen(false); setPct('');
    toast(`${shown.length - fail} prices changed${fail ? `, ${fail} failed` : ''}`); onDone();
  }
  return (
    <form className="row" onSubmit={go} style={{ gap: 8, alignItems: 'center' }}>
      <input value={pct} onChange={(e) => setPct(e.target.value)} type="number" step="0.5" inputMode="decimal" placeholder="e.g. 5 or -10" aria-label="Change prices by percent" style={{ width: 130 }} />
      <span className="small mut">% for {shown.length} products (rounded to the rupee)</span>
      <button className="btn ghost fixed" disabled={busy}>{busy ? 'Saving…' : 'Apply'}</button>
      <button type="button" className="chip" onClick={() => setOpen(false)}>Close</button>
    </form>
  );
}
