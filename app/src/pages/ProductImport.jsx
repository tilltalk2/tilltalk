import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, GST_RATES } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { readAny } from '../lib/importers.js';
import { Back } from '../lib/ui.jsx';

const FIELDS = [
  ['name', 'Name', /^(item|product)?\s*name|^item$|^product$|description|particular/i],
  ['price', 'Price (incl. GST)', /mrp|sell|sale|^price|^rate/i],
  ['gst', 'GST %', /gst|tax/i],
  ['hsn', 'HSN', /hsn|sac/i],
  ['barcode', 'Barcode', /bar\s*code|ean|upc|sku/i],
  ['cost', 'Cost price', /cost|purchase|buy/i],
  ['stock', 'Stock', /stock|qty|quantity|opening/i],
  ['unit', 'Unit', /unit|uom/i],
  ['wholesale', 'Wholesale price', /wholesale|dealer/i],
];
const num = (v) => { const x = parseFloat(String(v ?? '').replace(/[₹,\s]/g, '')); return isNaN(x) ? null : x; };

// Add or update many products at once from an Excel or CSV file.
export default function ProductImport() {
  const { store } = useSession();
  const [rows, setRows] = useState(null);
  const [map, setMap] = useState({});
  const [busy, setBusy] = useState('');
  const [have, setHave] = useState([]);
  useEffect(() => { fetchAll(() => supabase.from('products').select('id,name,barcode').eq('store_id', store.id).eq('active', true).order('id')).then(setHave); }, [store.id]);

  async function pick(e) {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      const r = await readAny(f);
      if (r.length < 2) { toast('The file needs a header row and at least one product'); return; }
      const head = r[0].map((h) => String(h).trim());
      const m = {};
      for (const [k, , re] of FIELDS) { const i = head.findIndex((h, j) => re.test(h) && !Object.values(m).includes(j)); if (i >= 0) m[k] = i; }
      setMap(m); setRows(r);
    } catch (x) { toast(x.message); }
  }
  const parsed = rows ? rows.slice(1).map((r) => {
    const g = (k) => (map[k] != null ? r[map[k]] : '');
    let gst = num(g('gst')); if (gst != null && gst > 0 && gst < 1) gst *= 100;
    return {
      name: String(g('name') || '').trim().slice(0, 80), price: num(g('price')), gst_rate: GST_RATES.includes(gst) ? gst : gst == null ? 5 : NaN,
      hsn: String(g('hsn') || '').replace(/\D/g, '').slice(0, 8), barcode: String(g('barcode') || '').replace(/\.0+$/, '').trim() || null,
      cost: num(g('cost')), stock: num(g('stock')), unit: String(g('unit') || '').trim().slice(0, 12), wholesale_price: num(g('wholesale')),
    };
  }).filter((p) => p.name) : [];
  const bad = parsed.filter((p) => p.price == null || p.price < 0 || isNaN(p.gst_rate) || (p.hsn && !/^\d{4,8}$/.test(p.hsn)));
  const good = parsed.filter((p) => !bad.includes(p));
  const match = (p) => have.find((h) => (p.barcode && h.barcode === p.barcode) || h.name.toLowerCase() === p.name.toLowerCase());

  async function go() {
    setBusy('Saving…');
    const ins = [], upd = [];
    for (const p of good) {
      const row = { name: p.name, price: p.price, gst_rate: p.gst_rate };
      if (p.hsn) row.hsn = p.hsn; if (p.barcode) row.barcode = p.barcode; if (p.cost != null) row.cost = p.cost;
      if (p.unit) row.unit = p.unit; if (p.wholesale_price != null) row.wholesale_price = p.wholesale_price;
      const h = match(p);
      if (h) upd.push([h.id, { ...row, ...(p.stock != null ? { stock: p.stock } : {}) }]);
      else ins.push({ ...row, store_id: store.id, hsn: row.hsn || '', unit: row.unit || '', barcode: row.barcode || null, cost: row.cost ?? null, wholesale_price: row.wholesale_price ?? null, stock: p.stock });
    }
    let fail = 0;
    for (let i = 0; i < ins.length; i += 200) {
      setBusy(`Adding ${Math.min(i + 200, ins.length)} of ${ins.length}…`);
      const { error } = await supabase.from('products').insert(ins.slice(i, i + 200));
      if (error) { toast(friendly(error)); fail += Math.min(200, ins.length - i); }
    }
    for (const [k, [id, row]] of upd.entries()) {
      if (k % 20 === 0) setBusy(`Updating ${k + 1} of ${upd.length}…`);
      const { error } = await supabase.from('products').update(row).eq('id', id);
      if (error) fail++;
    }
    setBusy('');
    toast(`${ins.length} added, ${upd.length} updated${fail ? `, ${fail} failed` : ''}`);
    setRows(null);
    fetchAll(() => supabase.from('products').select('id,name,barcode').eq('store_id', store.id).eq('active', true).order('id')).then(setHave);
  }

  return (
    <>
      <Back title="Add products from Excel" />
      <div className="card">
        <p className="mut" style={{ margin: 0 }}>Use an Excel (.xlsx) or CSV file with one product per row and a header row, for example: <b>Name, Price, GST, HSN, Barcode, Cost, Stock, Unit, Wholesale price</b>. Only Name and Price are needed.</p>
        <span className="small mut">Products already in TillTalk (same barcode or same name) are updated, not added twice. Prices include GST.</span>
        <label className="btn" style={{ cursor: 'pointer' }}>Choose file<input type="file" accept=".xlsx,.csv,text/csv" onChange={pick} style={{ display: 'none' }} /></label>
      </div>
      {rows && <>
        <section className="card">
          <h3>Columns</h3>
          <div className="grid2">
            {FIELDS.map(([k, l]) => (
              <label key={k}>{l}<select value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value === '' ? undefined : +e.target.value })}>
                <option value="">(none)</option>{rows[0].map((h, i) => <option key={i} value={i}>{String(h) || `Column ${i + 1}`}</option>)}
              </select></label>
            ))}
          </div>
        </section>
        <section className="card">
          <h3>{good.length} ready · {good.filter(match).length} will be updated</h3>
          {good.slice(0, 8).map((p, i) => <div className="bx" key={i} style={{ color: 'var(--ink)', fontSize: 14 }}><span>{p.name}{match(p) ? ' (update)' : ''}<span className="small mut"> · GST {p.gst_rate}%{p.stock != null ? ` · stock ${p.stock}` : ''}</span></span><b>{inr(p.price)}</b></div>)}
          {good.length > 8 && <span className="small mut">and {good.length - 8} more</span>}
          {bad.length > 0 && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>{bad.length} rows skipped (no price, or a GST rate/HSN that isn't valid), e.g. “{bad[0].name}”.</p>}
          <button className="btn" onClick={go} disabled={!!busy || !good.length}>{busy || `Save ${good.length} products`}</button>
        </section>
      </>}
    </>
  );
}
