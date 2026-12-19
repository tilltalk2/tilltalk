import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, localDate, waLink } from '../lib/format.js';
import { logSend } from '../lib/data.js';

export const PACKS = [
  ['jobs', 'Orders', 'Take orders with an advance and a ready-by date (tailors, laundry, repairs, bakeries).'],
  ['measure', 'Measurements', 'Keep each customer\'s measurements on their page (tailors, boutiques).'],
  ['eyes', 'Eye prescriptions', 'Record eye tests and send yearly eye-test reminders (opticians).'],
  ['gold', 'Gold and jewellery', 'Today\'s gold rate, weight × rate + making charges on the bill, and old-gold exchange (jewellers).'],
  ['tables', 'Restaurant tables', 'Open tables, add items as guests order, print kitchen tickets (KOT), then bill (restaurants, cafés).'],
  ['appointments', 'Appointments', 'Book customers in at the counter or let them ask online; send confirmations and reminders (salons, clinics, opticians).'],
  ['expiry', 'Expiry dates', 'Enter batch and expiry with purchases, and see what\'s expiring soon (pharmacies, groceries, bakeries).'],
  ['school', 'School and coaching fees', 'Students by class, fees raised for a whole class at once, and WhatsApp reminders to parents.'],
];

// Settings: switch trade tools on or off, and the gold rates.
export function PackSettings({ store, onSaved }) {
  const [packs, setPacks] = useState(store.packs || []);
  const g = store.settings?.gold || {};
  const [gold, setGold] = useState({ r24: g.r24 ?? '', r22: g.r22 ?? '', r18: g.r18 ?? '', making: g.making ?? '12', deduct: g.deduct ?? '2' });
  const [busy, setBusy] = useState(false);
  const toggle = (k) => setPacks((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  async function save(e) {
    e.preventDefault(); setBusy(true);
    const settings = { ...(store.settings || {}) };
    if (packs.includes('gold')) settings.gold = { r24: +gold.r24 || 0, r22: +gold.r22 || 0, r18: +gold.r18 || 0, making: +gold.making || 0, deduct: +gold.deduct || 0, updated: localDate() };
    const { error } = await supabase.from('stores').update({ packs, settings }).eq('id', store.id);
    setBusy(false);
    if (error) toast(friendly(error)); else { toast('Saved'); onSaved?.(); }
  }
  return (
    <form className="card" onSubmit={save}>
      <h3>Tools for your trade</h3>
      {PACKS.map(([k, l, d]) => (
        <label key={k} className="sw" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={packs.includes(k)} onChange={() => toggle(k)} /> <span><b>{l}</b><br /><span className="small mut">{d}</span></span></label>
      ))}
      {packs.includes('gold') && <>
        <div className="grid2">
          <label>24K rate (₹ per gram)<input value={gold.r24} onChange={(e) => setGold({ ...gold, r24: e.target.value })} type="number" min="0" step="0.01" inputMode="decimal" /></label>
          <label>22K rate (₹ per gram)<input value={gold.r22} onChange={(e) => setGold({ ...gold, r22: e.target.value })} type="number" min="0" step="0.01" inputMode="decimal" /></label>
          <label>18K rate (₹ per gram)<input value={gold.r18} onChange={(e) => setGold({ ...gold, r18: e.target.value })} type="number" min="0" step="0.01" inputMode="decimal" /></label>
          <label>Making charges (%)<input value={gold.making} onChange={(e) => setGold({ ...gold, making: e.target.value })} type="number" min="0" step="0.1" inputMode="decimal" /></label>
          <label>Old-gold deduction (%)<input value={gold.deduct} onChange={(e) => setGold({ ...gold, deduct: e.target.value })} type="number" min="0" step="0.1" inputMode="decimal" /></label>
        </div>
        <p className="small mut" style={{ margin: 0 }}>Update the rates each morning. {g.updated ? `Last updated ${dstr(g.updated)}.` : ''} Jewellery bills use 3% GST on gold value plus making charges.</p>
      </>}
      <button className="btn ghost" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

// Bill screen: a gold item, or old gold taken in exchange.
export function GoldItem({ store, onAdd, onClose }) {
  const G = store.settings?.gold || {};
  const [f, setF] = useState({ kind: 'sell', name: '', w: '', k: '22', making: String(G.making ?? 12), stones: '' });
  const rate = +G['r' + f.k] || 0;
  const metal = (+f.w || 0) * rate;
  const sell = f.kind === 'sell';
  const making = sell ? metal * (+f.making || 0) / 100 : 0;
  const stones = sell ? +f.stones || 0 : 0;
  const base = metal + making + stones;
  const price = sell ? Math.round(base * 1.03 * 100) / 100 : -Math.round(metal * (1 - (+G.deduct || 0) / 100) * 100) / 100;
  function add(e) {
    e.preventDefault();
    if (!(+f.w > 0) || !rate) return;
    const label = sell
      ? `${f.name.trim() || 'Gold item'} ${f.k}K, ${+f.w} g @ ${inr(rate)}/g + making ${+f.making}%${stones ? ` + stones ${inr(stones)}` : ''}`
      : `Old gold exchange ${f.k}K, ${+f.w} g @ ${inr(rate)}/g less ${+G.deduct || 0}%`;
    onAdd({ name: label.slice(0, 120), price, qty: 1, gst_rate: sell ? 3 : 0 });
    onClose();
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Gold item">
      <form className="card" onSubmit={add}>
        <div className="seg">{[['sell', 'Sell jewellery'], ['old', 'Old gold in exchange']].map(([k, l]) => <button type="button" key={k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k })}>{l}</button>)}</div>
        {sell && <label>Item<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Chain, bangle" /></label>}
        <div className="grid2">
          <label>Weight (grams)<input value={f.w} onChange={(e) => setF({ ...f, w: e.target.value })} type="number" min="0" step="0.001" inputMode="decimal" required /></label>
          <label>Purity<select value={f.k} onChange={(e) => setF({ ...f, k: e.target.value })}>{['24', '22', '18'].map((k) => <option key={k} value={k}>{k}K ({G['r' + k] ? inr(G['r' + k]) + '/g' : 'no rate set'})</option>)}</select></label>
          {sell && <label>Making (%)<input value={f.making} onChange={(e) => setF({ ...f, making: e.target.value })} type="number" min="0" step="0.1" inputMode="decimal" /></label>}
          {sell && <label>Stones / other (₹)<input value={f.stones} onChange={(e) => setF({ ...f, stones: e.target.value })} type="number" min="0" inputMode="decimal" /></label>}
        </div>
        {!rate && <p className="err">Set today's {f.k}K rate in Settings → Tools for your trade.</p>}
        {rate > 0 && +f.w > 0 && <div className="rcpt" style={{ display: 'grid', gap: 4 }}>
          <div className="bx"><span>Gold value</span><span>{inr(metal)}</span></div>
          {sell && <div className="bx"><span>Making</span><span>{inr(making)}</span></div>}
          {stones > 0 && <div className="bx"><span>Stones / other</span><span>{inr(stones)}</span></div>}
          {sell && <div className="bx"><span>GST 3%</span><span>{inr(base * 0.03)}</span></div>}
          {!sell && <div className="bx"><span>Less {+G.deduct || 0}%</span><span>−{inr(metal * (+G.deduct || 0) / 100)}</span></div>}
          <div className="bx"><b>{sell ? 'Price' : 'Taken off the bill'}</b><b>{inr(Math.abs(price))}</b></div>
        </div>}
        <div className="row"><button className="btn" disabled={!rate || !(+f.w > 0)}>Add to bill</button><button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  );
}

const GARMENTS = {
  'Shirt / Kurta': ['Neck', 'Chest', 'Waist', 'Shoulder', 'Sleeve', 'Length'],
  'Pant': ['Waist', 'Hip', 'Thigh', 'Knee', 'Bottom', 'Length', 'Inseam'],
  'Blouse': ['Bust', 'Under bust', 'Waist', 'Shoulder', 'Armhole', 'Sleeve', 'Length'],
  'Salwar / Churidar': ['Waist', 'Hip', 'Thigh', 'Knee', 'Ankle', 'Length'],
};

// Customer page: measurements (inches), per garment.
export function Measurements({ c, onSaved }) {
  const { store, user } = useSession();
  const [m, setM] = useState(c.measurements || {});
  const [open, setOpen] = useState(Object.keys(c.measurements || {}).filter((k) => GARMENTS[k])[0] || 'Shirt / Kurta');
  const [busy, setBusy] = useState(false);
  useEffect(() => setM(c.measurements || {}), [c.id]);
  const set = (g, k, v) => setM((x) => ({ ...x, [g]: { ...(x[g] || {}), [k]: v } }));
  async function save() {
    setBusy(true);
    const clean = {};
    for (const [g, v] of Object.entries(m)) {
      if (g === 'notes') { if (String(v).trim()) clean.notes = String(v).slice(0, 500); continue; }
      const row = Object.fromEntries(Object.entries(v || {}).filter(([, x]) => String(x).trim() !== '').map(([k, x]) => [k, String(x).slice(0, 10)]));
      if (Object.keys(row).length) clean[g] = row;
    }
    const { error } = await supabase.from('customers').update({ measurements: clean, measured_at: new Date().toISOString() }).eq('id', c.id);
    setBusy(false);
    if (error) toast(friendly(error)); else { toast('Measurements saved'); onSaved(); }
  }
  const text = () => {
    let t = `*${store.name}*\nYour measurements (inches)\n`;
    for (const [g, v] of Object.entries(c.measurements || {})) if (g !== 'notes') t += `\n${g}: ` + Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ');
    if (c.measurements?.notes) t += `\nNotes: ${c.measurements.notes}`;
    return t;
  };
  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}><h3 style={{ margin: 0 }}>Measurements</h3>{c.measured_at && <span className="small mut">Taken {dstr(c.measured_at)}</span>}</div>
      <div className="chips">{Object.keys(GARMENTS).map((g) => <button key={g} type="button" className={'chip' + (open === g ? ' on' : '')} onClick={() => setOpen(g)}>{g}{m[g] && Object.keys(m[g]).length ? ' ✓' : ''}</button>)}</div>
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
        {GARMENTS[open].map((k) => <label key={k}>{k}<input value={m[open]?.[k] ?? ''} onChange={(e) => set(open, k, e.target.value)} inputMode="decimal" /></label>)}
      </div>
      <label>Notes<input value={m.notes || ''} onChange={(e) => setM({ ...m, notes: e.target.value })} placeholder="Fit, style, fabric…" /></label>
      <div className="row">
        <button className="btn ghost" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save measurements'}</button>
        {c.measured_at && !c.sms_only && <a className="chip" href={waLink(c.phone, text())} target="_blank" rel="noopener" onClick={() => logSend({ storeId: store.id, customerId: c.id, kind: 'manual', category: 'util', userId: user.id })}>Send on WhatsApp</a>}
      </div>
    </div>
  );
}

const EYE = ['SPH', 'CYL', 'AXIS', 'ADD'];
// Customer page: eye test results.
export function Prescriptions({ c }) {
  const { store, can } = useSession();
  const [list, setList] = useState(null);
  const [f, setF] = useState(null);
  const load = () => supabase.from('prescriptions').select('*').eq('customer_id', c.id).order('tested_on', { ascending: false }).then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [c.id]);
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.from('prescriptions').insert({ store_id: store.id, customer_id: c.id, tested_on: f.day, right_eye: f.r, left_eye: f.l, pd: f.pd.trim() });
    if (error) toast(friendly(error)); else { toast('Prescription saved'); setF(null); load(); }
  }
  async function del(id) {
    const { error } = await supabase.from('prescriptions').delete().eq('id', id);
    if (error) toast(friendly(error)); else load();
  }
  const eyeRow = (side, label) => (
    <div style={{ display: 'grid', gridTemplateColumns: '64px repeat(4,minmax(0,1fr))', gap: 6, alignItems: 'end' }}>
      <span className="small">{label}</span>
      {EYE.map((k) => <input key={k} aria-label={`${label} ${k}`} placeholder={k} value={f[side][k] || ''} onChange={(e) => setF({ ...f, [side]: { ...f[side], [k]: e.target.value } })} />)}
    </div>
  );
  const show = (e) => EYE.filter((k) => e?.[k]).map((k) => `${k} ${e[k]}`).join(' · ') || '—';
  return (
    <div className="card">
      <h3>Eye prescriptions</h3>
      {list?.map((p) => (
        <div key={p.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'grid', gap: 2 }}>
          <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{dstr(p.tested_on)}</b>{can('settings') && <button className="chip" onClick={() => del(p.id)}>Delete</button>}</div>
          <span className="small">Right: {show(p.right_eye)}</span>
          <span className="small">Left: {show(p.left_eye)}</span>
          {p.pd && <span className="small mut">PD {p.pd}</span>}
        </div>
      ))}
      {list && !list.length && <p className="empty">No eye tests recorded.</p>}
      {!f ? <button className="btn ghost" onClick={() => setF({ day: localDate(), r: {}, l: {}, pd: '' })}>Add eye test</button> : (
        <form onSubmit={save} style={{ display: 'grid', gap: 8 }}>
          <label>Tested on<input type="date" value={f.day} max={localDate()} onChange={(e) => setF({ ...f, day: e.target.value })} required /></label>
          {eyeRow('r', 'Right')}
          {eyeRow('l', 'Left')}
          <label>PD<input value={f.pd} onChange={(e) => setF({ ...f, pd: e.target.value })} placeholder="e.g. 62" /></label>
          <div className="row"><button className="btn">Save</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}
