import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, GST_RATES } from '../lib/format.js';
import { Loading } from '../lib/ui.jsx';
import { ORDER_GST } from './Orders.jsx';
import Scanner from '../lib/Scanner.jsx';

// Make a new bill, or edit one (/bill/:id/edit, owner/manager only).
export default function NewBill() {
  const { store } = useSession();
  const { id: editId } = useParams();
  const [qs] = useSearchParams();
  const jobId = !editId ? qs.get('job') : null;
  const [job, setJob] = useState(null);
  const nav = useNavigate();
  const [products, setProducts] = useState(null);
  const [cart, setCart] = useState([]);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [found, setFound] = useState(null);
  const [disc, setDisc] = useState('');
  const [mode, setMode] = useState('Cash');
  const [code, setCode] = useState('');
  const [custom, setCustom] = useState({ n: '', p: '', q: '1', g: '5' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [find, setFind] = useState('');
  const [scan, setScan] = useState(false);

  useEffect(() => {
    supabase.from('products').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data }) => setProducts(data || []));
  }, [store.id]);

  // Load the bill being edited
  useEffect(() => {
    if (!editId) return;
    supabase.from('bills').select('*, bill_items(*), customer:customers(name,phone)').eq('id', editId).single().then(({ data }) => {
      if (!data) return;
      setCart(data.bill_items.map((i) => ({ pid: i.product_id || undefined, name: i.name, price: +i.price, qty: +i.qty, gst_rate: +i.gst_rate, cost: i.cost })));
      setDisc(+data.discount ? String(+data.discount) : '');
      setMode(data.payment_mode);
      if (data.customer) { setPhone(data.customer.phone); setName(data.customer.name); }
    });
  }, [editId]);

  // Bill an order: one line for the order, advance noted
  useEffect(() => {
    if (!jobId) return;
    supabase.from('jobs').select('*, customer:customers(name,phone)').eq('id', jobId).maybeSingle().then(({ data }) => {
      if (!data) return;
      setJob(data);
      setCart([{ name: `Order #${data.job_no}: ${data.title}`, price: +data.total, qty: 1, gst_rate: ORDER_GST[store.type] ?? 5 }]);
      if (data.customer) { setPhone(data.customer.phone); setName(data.customer.name); }
    });
  }, [jobId]);

  // Look up the customer as the mobile number is typed
  useEffect(() => {
    const p = tenDigits(phone);
    if (p.length !== 10) { setFound(null); return; }
    let live = true;
    supabase.from('customers').select('id,name').eq('store_id', store.id).eq('phone', p).maybeSingle().then(async ({ data }) => {
      if (!live) return;
      if (!data) { setFound({ isNew: true }); return; }
      const { data: st } = await supabase.from('customer_stats').select('*').eq('customer_id', data.id).maybeSingle();
      if (!live) return;
      setFound({ ...data, stats: st });
      setName((n) => n || data.name);
    });
    return () => { live = false; };
  }, [phone, store.id]);

  const t = useMemo(() => {
    const sub = cart.reduce((a, i) => a + i.price * i.qty, 0);
    const d = Math.min(Math.max(0, +disc || 0), Math.max(sub, 0));
    const total = sub - d, f = sub > 0 ? total / sub : 1;
    const gst = cart.reduce((a, i) => a + (i.price * i.qty * f * i.gst_rate) / (100 + i.gst_rate), 0);
    return { sub, d, total, gst };
  }, [cart, disc]);

  const add = (p) => setCart((c) => {
    const ix = c.findIndex((i) => i.pid === p.id);
    if (ix >= 0) return c.map((i, k) => (k === ix ? { ...i, qty: i.qty + 1 } : i));
    return [...c, { pid: p.id, name: p.name, price: +p.price, qty: 1, gst_rate: +p.gst_rate, cost: p.cost }];
  });
  const bump = (k, by) => setCart((c) => c.map((i, j) => (j === k ? { ...i, qty: i.qty + by } : i)).filter((i) => i.qty > 0));

  const byCode = (c) => products.find((p) => p.barcode && p.barcode.trim() === c.trim());
  function onScan(c) {
    const p = byCode(c);
    if (p) { add(p); toast(`Added ${p.name}`); }
    else toast(`No product has barcode ${c}. Add it in Settings → Products.`);
  }
  const fl = find.trim().toLowerCase();
  const shown = !fl ? products : products.filter((p) => p.name.toLowerCase().includes(fl) || (p.barcode || '').includes(fl));
  function findEnter(e) {
    e.preventDefault();
    if (!fl) return;
    const p = byCode(find) || (shown.length === 1 ? shown[0] : null);
    if (p) { add(p); setFind(''); } else toast(shown.length > 1 ? 'Several products match. Tap the one you want.' : /^\d{6,}$/.test(fl) ? `No product has barcode ${find.trim()}. Add it in Settings → Products.` : 'No product matches.');
  }

  function addCustom(e) {
    e.preventDefault();
    const price = +custom.p;
    if (!custom.n.trim() || !(price >= 0)) return;
    setCart((c) => [...c, { name: custom.n.trim(), price, qty: Math.max(1, +custom.q || 1), gst_rate: +custom.g }]);
    setCustom({ ...custom, n: '', p: '', q: '1' });
  }

  async function save() {
    setErr('');
    const p = tenDigits(phone);
    if (p && p.length !== 10) { setErr('Enter a 10-digit mobile number, or leave it empty for a walk-in.'); return; }
    if (mode === 'Credit' && !p) { setErr('Credit bills need the customer\'s mobile number.'); return; }
    setBusy(true);
    const items = cart.map(({ pid, name, price, qty, gst_rate, cost }) => ({ name, price, qty, gst_rate, cost: cost ?? '', product_id: pid || '' }));
    if (editId) {
      const { error } = await supabase.rpc('edit_bill', { p_bill: editId, p_items: items, p_discount: t.d, p_mode: mode, p_customer_phone: p || null, p_customer_name: name || null });
      setBusy(false);
      if (error) { setErr(friendly(error)); return; }
      toast('Bill updated');
      nav(`/bill/${editId}`, { replace: true });
      return;
    }
    const { data, error } = await supabase.rpc('create_bill', {
      p_store: store.id, p_items: items, p_discount: t.d, p_mode: mode,
      p_customer_phone: p || null, p_customer_name: name || null, p_offer_code: code.trim() || null,
      p_job: job ? job.id : null,
    });
    setBusy(false);
    if (error) { setErr(friendly(error)); return; }
    toast(`Bill #${data[0].bill_no} saved`);
    nav(`/bill/${data[0].bill_id}`, { replace: true });
  }

  if (!products) return <Loading />;
  return (
    <>
      {scan && <Scanner keepOpen title="Scan items" onCode={onScan} onClose={() => setScan(false)} />}
      <h2>{editId ? 'Edit bill' : job ? `Bill order #${job.job_no}` : 'New bill'}</h2>
      {job && +job.advance > 0 && <p className="note">Advance of {inr(job.advance)} already paid, so collect {inr(Math.max(0, t.total - job.advance))} now.</p>}
      <div className="grid2">
        <label>Customer mobile<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Leave empty for walk-in" autoComplete="off" /></label>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name" /></label>
      </div>
      {found && <p className="small mut" style={{ margin: '-8px 0 0' }}>
        {found.isNew ? 'New customer: they\'ll be saved with this bill.'
          : `Returning customer · ${found.stats?.visits || 0} visits · spent ${inr(found.stats?.spent || 0)}${+found.stats?.credit_due ? ` · ${inr(found.stats.credit_due)} credit pending` : ''}`}
      </p>}

      <section style={{ display: 'grid', gap: 8 }}>
        <h3>Tap to add</h3>
        {products.length > 0 && <form className="row" onSubmit={findEnter} style={{ gap: 8 }}>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search, or use a barcode scanner" aria-label="Search products or type a barcode" autoComplete="off" style={{ flex: 1 }} />
          <button type="button" className="btn ghost" onClick={() => setScan(true)}>Scan</button>
        </form>}
        <div className="chips">
          {shown.slice(0, 60).map((p) => {
            const st = p.stock == null ? null : +p.stock;
            const low = st != null && p.low_at != null && st <= +p.low_at;
            return <button key={p.id} className={'chip' + (low ? ' low' : '') + (st != null && st <= 0 ? ' out' : '')} onClick={() => add(p)}>{p.name}<b>{inr(p.price)}</b>{st != null && <span className="st">{st <= 0 ? 'Out of stock' : `${st} left`}</span>}</button>;
          })}
          {products.length > 0 && !shown.length && <span className="small mut">No product matches “{find}”.</span>}
          {!products.length && <span className="small mut">Add your products in Settings.</span>}
        </div>
        <form className="row3" onSubmit={addCustom}>
          <input value={custom.n} onChange={(e) => setCustom({ ...custom, n: e.target.value })} placeholder="Other item" aria-label="Item name" required />
          <input value={custom.p} onChange={(e) => setCustom({ ...custom, p: e.target.value })} type="number" step="0.01" min="0" inputMode="decimal" placeholder="Price" aria-label="Price incl. GST" required />
          <select value={custom.g} onChange={(e) => setCustom({ ...custom, g: e.target.value })} aria-label="GST rate">{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select>
          <button className="btn ghost">Add</button>
        </form>
      </section>

      <div className="cart">
        {cart.map((i, k) => (
          <div className="line" key={k}>
            <div><div>{i.name}</div><div className="small mut">{inr(i.price)} · GST {i.gst_rate}%{(() => { const p = i.pid && products.find((x) => x.id === i.pid); return p && p.stock != null && i.qty > +p.stock && !editId ? ` · only ${+p.stock} in stock` : ''; })()}</div></div>
            <div className="qty"><button onClick={() => bump(k, -1)} aria-label="One less">−</button><span>{i.qty}</span><button onClick={() => bump(k, 1)} aria-label="One more">+</button></div>
            <b>{inr(i.price * i.qty)}</b>
          </div>
        ))}
        {!cart.length && <p className="empty">No items yet.</p>}
      </div>

      <div className="grid2">
        <label>Discount (₹)<input value={disc} onChange={(e) => setDisc(e.target.value)} type="number" min="0" inputMode="decimal" /></label>
        {!editId && <label>Offer code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Optional" autoComplete="off" /></label>}
        <div style={{ display: 'grid', gap: 4 }}>
          <span className="small mut">Payment</span>
          <div className="seg">{['Cash', 'UPI', 'Card', 'Credit'].map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>)}</div>
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="total">
        <div>
          <div className="small mut">{t.d ? `After ${inr(t.d)} off · ` : ''}incl. GST {inr(t.gst)}</div>
          <div className="big">{inr(t.total)}</div>
        </div>
        <button className="btn" onClick={save} disabled={!cart.length || busy}>{busy ? 'Saving…' : editId ? 'Save changes' : 'Save bill'}</button>
      </div>
    </>
  );
}
