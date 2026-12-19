import { useEffect, useRef, useState } from 'react';
import { inr } from './format.js';

// Pick a size or colour of a product that comes in several.
export function VariantPicker({ group, items, onPick, onClose }) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Choose ${group}`}>
      <div className="card">
        <h3>{group}</h3>
        <div className="chips">
          {items.map((p) => {
            const st = p.stock == null ? null : +p.stock;
            return (
              <button key={p.id} className={'chip' + (st != null && st <= 0 ? ' out' : '')} onClick={() => { onPick(p); onClose(); }}>
                {p.variant || p.name}<b>{inr(p.price)}</b>{st != null && <span className="st">{st <= 0 ? 'Out of stock' : `${st} left`}</span>}
              </button>
            );
          })}
        </div>
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

const UNIT_STEPS = { kg: [0.25, 0.5, 1, 2], g: [100, 250, 500, 1000], l: [0.5, 1, 2], ml: [250, 500, 1000], m: [0.5, 1, 2, 5] };
export const unitOf = (p) => (p.unit || 'kg').toLowerCase();
export const fmtQty = (q) => String(Math.round(+q * 1000) / 1000);

// Reads the weight from a weighing scale plugged into a computer (Chrome/Edge, USB or serial cable).
export const scaleSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;
export async function readScale(timeoutMs = 4000) {
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: +(localStorage.getItem('tt_scale_baud') || 9600) });
  const reader = port.readable.getReader();
  const dec = new TextDecoder();
  let buf = '', val = null;
  const end = Date.now() + timeoutMs;
  try {
    while (Date.now() < end && val == null) {
      const r = await Promise.race([reader.read(), new Promise((res) => setTimeout(() => res({ timeout: true }), 600))]);
      if (r.done) break;
      if (r.value) buf += dec.decode(r.value);
      const nums = buf.match(/-?\d+(?:\.\d+)?/g);
      // scales repeat readings line by line; take the last complete one
      if (nums && nums.length >= 2) val = parseFloat(nums[nums.length - 2]);
    }
    if (val == null) { const nums = buf.match(/-?\d+(?:\.\d+)?/g); if (nums) val = parseFloat(nums[nums.length - 1]); }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
    reader.releaseLock();
    await port.close().catch(() => {});
  }
  if (val == null || !(val > 0)) throw new Error('No weight read from the scale');
  return val;
}

// How much of a loose item: by weight/length, or by the amount the customer wants.
export function WeightDialog({ product, qty: start, onDone, onClose }) {
  const u = unitOf(product);
  const [q, setQ] = useState(start ? fmtQty(start) : '');
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const price = +product.price;
  const qty = amt !== '' ? (+amt > 0 && price > 0 ? Math.round((+amt / price) * 1000) / 1000 : 0) : +q || 0;
  async function scale() {
    setErr('');
    try { const v = await readScale(); setAmt(''); setQ(fmtQty(v)); }
    catch (e) { setErr(e.name === 'NotFoundError' ? 'No scale chosen.' : `${e.message}. Check the cable and that the scale is on.`); }
  }
  function done(e) {
    e.preventDefault();
    if (!(qty > 0)) { setErr(`Enter how many ${u}, or the amount in ₹.`); return; }
    onDone(qty); onClose();
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`How much ${product.name}`}>
      <form className="card" onSubmit={done}>
        <h3>{product.name}</h3>
        <span className="small mut">{inr(price)} per {u}</span>
        <div className="chips">
          {(UNIT_STEPS[u] || [0.5, 1, 2]).map((s) => <button type="button" key={s} className="chip" onClick={() => { setAmt(''); setQ(String(s)); }}>{s} {u}</button>)}
        </div>
        <div className="grid2">
          <label>Quantity ({u})<input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setAmt(''); }} type="number" step="0.001" min="0" inputMode="decimal" /></label>
          <label>Or amount (₹)<input value={amt} onChange={(e) => setAmt(e.target.value)} type="number" step="0.01" min="0" inputMode="decimal" placeholder="e.g. 50" /></label>
        </div>
        {scaleSupported() && <button type="button" className="btn ghost" onClick={scale}>Read from weighing scale</button>}
        {qty > 0 && <b>{fmtQty(qty)} {u} = {inr(qty * price)}</b>}
        {err && <p className="err">{err}</p>}
        <div className="row"><button className="btn">Add</button><button type="button" className="btn ghost" onClick={onClose}>Close</button></div>
      </form>
    </div>
  );
}

// Indian-style amount in words for invoices: "Rupees One Thousand Two Hundred Fifty Only".
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); }
function three(n) { return (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : ''); }
export function inWords(amount) {
  let r = Math.floor(Math.abs(+amount || 0)); const p = Math.round((Math.abs(+amount || 0) - r) * 100);
  if (r === 0 && p === 0) return 'Rupees Zero Only';
  const parts = [];
  const cr = Math.floor(r / 1e7); r %= 1e7;
  const la = Math.floor(r / 1e5); r %= 1e5;
  const th = Math.floor(r / 1e3); r %= 1e3;
  if (cr) parts.push(three(cr) + ' Crore');
  if (la) parts.push(two(la) + ' Lakh');
  if (th) parts.push(two(th) + ' Thousand');
  if (r) parts.push(three(r));
  return 'Rupees ' + (parts.join(' ') || 'Zero') + (p ? ` and ${two(p)} Paise` : '') + ' Only';
}
