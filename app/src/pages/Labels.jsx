import { useEffect, useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back, Loading } from '../lib/ui.jsx';

// EAN-13 starting with 2 (for use inside the shop), with its check digit.
export function shopCode() {
  const d = '2' + Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join('');
  const sum = d.split('').reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0);
  return d + ((10 - (sum % 10)) % 10);
}
const svg = (code) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try { JsBarcode(el, code, { format: /^\d{13}$/.test(code) ? 'EAN13' : 'CODE128', width: 1.6, height: 38, fontSize: 12, margin: 0, displayValue: true }); }
  catch { JsBarcode(el, code, { format: 'CODE128', width: 1.4, height: 38, fontSize: 12, margin: 0 }); }
  return el.outerHTML;
};

// Price and barcode stickers: an A4 sheet (3 × 8) or a roll of 50 × 25 mm labels.
export default function Labels() {
  const { store } = useSession();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [n, setN] = useState({});
  const [size, setSize] = useState('a4');
  const [show, setShow] = useState(false);
  const load = () => fetchAll(() => supabase.from('products').select('id,name,price,barcode,variant').eq('store_id', store.id).eq('active', true).order('name')).then(setList);
  useEffect(() => { load(); }, [store.id]);
  const ql = q.trim().toLowerCase();
  const shown = (list || []).filter((p) => !ql || p.name.toLowerCase().includes(ql));
  const picked = (list || []).filter((p) => +n[p.id] > 0);
  const noCode = picked.filter((p) => !p.barcode);

  async function giveCodes() {
    const used = new Set((list || []).map((p) => p.barcode).filter(Boolean));
    for (const p of noCode) {
      let c; do { c = shopCode(); } while (used.has(c)); used.add(c);
      const { error } = await supabase.from('products').update({ barcode: c }).eq('id', p.id);
      if (error) { toast(friendly(error)); return; }
    }
    toast(`${noCode.length} products got barcodes`); load();
  }
  const labels = useMemo(() => picked.flatMap((p) => Array.from({ length: Math.min(200, +n[p.id]) }, () => p)), [picked, n]);
  useEffect(() => { if (show) setTimeout(() => window.print(), 400); }, [show]);

  if (show) return (
    <>
      <style>{`@media print { .noprint { display: none !important } } html, body, #root, main { background: #fff !important; color: #000 !important; padding: 0 !important; }
        header.top, nav.tabs { display: none !important; }
        ${size === 'a4' ? `@page { size: A4; margin: 8mm } .lb { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; } .lab { height: 34mm; }`
          : `@page { size: 50mm 25mm; margin: 0 } .lb { display: block } .lab { width: 50mm; height: 25mm; page-break-after: always; }`}
        .lab { box-sizing: border-box; padding: 2mm; text-align: center; overflow: hidden; font: 10px Arial; color: #000; border: ${size === 'a4' ? '1px dashed #ccc' : '0'}; }
        .lab b { display: block; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .lab .pr { font-size: 13px; font-weight: 700; }
        .lab svg { max-width: 100%; height: ${size === 'a4' ? '16mm' : '11mm'}; }`}</style>
      <div className="noprint row" style={{ padding: 8 }}><button className="btn" onClick={() => window.print()}>Print</button><button className="btn ghost" onClick={() => setShow(false)}>Back</button></div>
      <div className="lb">
        {labels.map((p, k) => (
          <div className="lab" key={k}>
            <b>{p.name}</b>
            <div className="pr">{inr(p.price)}</div>
            {p.barcode && <div dangerouslySetInnerHTML={{ __html: svg(p.barcode) }} />}
          </div>
        ))}
      </div>
    </>
  );
  return (
    <>
      <Back title="Price and barcode labels" />
      {!list ? <Loading /> : <>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />
        <div className="list">
          {shown.slice(0, 200).map((p) => (
            <div className="item" key={p.id} style={{ cursor: 'default' }}>
              <div className="grow">{p.name}<div className="small mut">{inr(p.price)} · {p.barcode || 'no barcode yet'}</div></div>
              <input aria-label={`How many labels for ${p.name}`} type="number" min="0" max="200" inputMode="numeric" value={n[p.id] || ''} onChange={(e) => setN({ ...n, [p.id]: e.target.value })} placeholder="0" style={{ width: 70 }} />
            </div>
          ))}
        </div>
        <div className="seg"><button className={size === 'a4' ? 'on' : ''} onClick={() => setSize('a4')}>A4 sticker sheet (24)</button><button className={size === 'roll' ? 'on' : ''} onClick={() => setSize('roll')}>Label printer 50 × 25 mm</button></div>
        {noCode.length > 0 && <div className="note" style={{ display: 'grid', gap: 6 }}>
          <span>{noCode.length} picked product{noCode.length === 1 ? ' has' : 's have'} no barcode.</span>
          <button className="btn ghost" onClick={giveCodes}>Make barcodes for them</button>
          <span className="small mut">Shop barcodes start with 2, so they never clash with codes printed by brands.</span>
        </div>}
        <button className="btn" disabled={!labels.length} onClick={() => setShow(true)}>Print {labels.length} label{labels.length === 1 ? '' : 's'}</button>
      </>}
    </>
  );
}
