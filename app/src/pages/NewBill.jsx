import { t as tr } from '../lib/i18n.js';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, GST_RATES } from '../lib/format.js';
import { Loading } from '../lib/ui.jsx';
import { ORDER_GST } from './Orders.jsx';
import Scanner from '../lib/Scanner.jsx';
import { GoldItem } from './Packs.jsx';
import { newRef, enqueue, isNetErr, saveProducts, loadProducts } from '../lib/offline.js';

// Make a new bill, or edit one (/bill/:id/edit, owner/manager only).
export default function NewBill() {
  const { store } = useSession();
  const { id: editId } = useParams();
  const [qs] = useSearchParams();
  const jobId = !editId ? qs.get('job') : null;
  const quoteMode = !editId && qs.get('quote') === 'new';
  const quoteId = !editId && qs.get('quote') && qs.get('quote') !== 'new' ? qs.get('quote') : null;
  const [quote, setQuote] = useState(null);
  const [days, setDays] = useState('15');
  const [codeInfo, setCodeInfo] = useState(null);
  const [usePts, setUsePts] = useState(false);
  const [agree, setAgree] = useState(false);
  const loy = store.settings?.loyalty?.on ? { per: +store.settings.loyalty.earn_per || 100, val: +store.settings.loyalty.point_value || 1, min: +store.settings.loyalty.min_redeem || 0 } : null;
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
  const [gold, setGold] = useState(false);
  const [ref] = useState(newRef);

  useEffect(() => {
    supabase.from('products').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data, error }) => {
      if (error) { setProducts(loadProducts(store.id) || []); return; }
      setProducts(data || []); saveProducts(store.id, data || []);
    });
  }, [store.id]);

  // Load the bill being edited
  useEffect(() => {
    if (!editId) return;
    supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(name,phone)').eq('id', editId).single().then(({ data }) => {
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

  // Bill a quote: its items, discount and customer
  useEffect(() => {
    if (!quoteId) return;
    supabase.from('quotes').select('*, customer:customers(name,phone)').eq('id', quoteId).maybeSingle().then(({ data }) => {
      if (!data) return;
      setQuote(data);
      setCart(data.items.map((i) => ({ pid: i.product_id || undefined, name: i.name, price: +i.price, qty: +i.qty, gst_rate: +i.gst_rate, cost: i.cost === '' ? undefined : i.cost })));
      setDisc(+data.discount ? String(+data.discount) : '');
      if (data.customer) { setPhone(data.customer.phone); setName(data.customer.name); }
    });
  }, [quoteId]);

  // What a typed code means (offer or referral), checked as it's typed
  useEffect(() => {
    const c = code.trim();
    if (!c || editId) { setCodeInfo(null); return; }
    let live = true;
    const tm = setTimeout(() => {
      supabase.rpc('check_code', { p_store: store.id, p_code: c, p_phone: tenDigits(phone) || null }).then(({ data }) => live && setCodeInfo(data));
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [code, phone, store.id]);

  // Look up the customer as the mobile number is typed
  useEffect(() => {
    const p = tenDigits(phone);
    if (p.length !== 10) { setFound(null); return; }
    let live = true;
    supabase.from('customers').select('id,name,points,consent_at,opted_out').eq('store_id', store.id).eq('phone', p).maybeSingle().then(async ({ data }) => {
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
    const ref = codeInfo?.kind === 'referral' && codeInfo.ok ? Math.min(+codeInfo.discount || 0, sub - d) : 0;
    let pts = 0;
    if (loy && loy.val > 0 && usePts && found?.points >= Math.max(loy.min, 1) && !editId && !quoteMode) { pts = Math.min(found.points, Math.floor((sub - d - ref) / loy.val)); if (pts < loy.min) pts = 0; }
    const off = d + ref + (loy ? pts * loy.val : 0);
    const total = sub - Math.min(off, sub), f = sub > 0 ? total / sub : 1;
    const gst = cart.reduce((a, i) => a + (i.price * i.qty * f * i.gst_rate) / (100 + i.gst_rate), 0);
    return { sub, d, ref, pts, off: Math.min(off, sub), total, gst };
  }, [cart, disc, codeInfo, usePts, found, loy?.val]);

  const add = (p) => setCart((c) => {
    const ix = c.findIndex((i) => i.pid === p.id);
    if (ix >= 0) return c.map((i, k) => (k === ix ? { ...i, qty: i.qty + 1 } : i));
    return [...c, { pid: p.id, name: p.name, price: +p.price, qty: 1, gst_rate: +p.gst_rate, cost: p.cost }];
  });
  const bump = (k, by) => setCart((c) => c.map((i, j) => (j === k ? { ...i, qty: i.qty + by } : i)).filter((i) => i.qty > 0));

  const byCode = (c) => products.find((p) => p.barcode && p.barcode.trim() === c.trim());
  function onScan(c) {
    const p = byCode(c);
    if (!p) return { ok: false, text: `Not found: ${c}. Add this barcode to a product in Settings → Products.` };
    const have = cart.find((i) => i.pid === p.id)?.qty || 0;   // shown count; add() itself is always up to date
    add(p);
    return { ok: true, text: `✓ ${p.name} · ${inr(p.price)}${have ? ` (now ${have + 1})` : ''}` };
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
    if (quoteMode && !p) { setErr('Add the customer\'s mobile number to make a quote.'); return; }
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
    if (quoteMode) {
      const { data, error } = await supabase.rpc('create_quote', { p_store: store.id, p_items: items, p_discount: t.d, p_customer_phone: p, p_customer_name: name || null, p_valid_days: +days || 15 });
      setBusy(false);
      if (error) { setErr(friendly(error)); return; }
      toast(`Quote #${data[0].quote_no} saved`);
      nav(`/quotes/${data[0].quote_id}`, { replace: true });
      return;
    }
    const args = {
      p_store: store.id, p_items: items, p_discount: t.d, p_mode: mode,
      p_customer_phone: p || null, p_customer_name: name || null, p_offer_code: code.trim() || null,
      p_job: job ? job.id : null, p_quote: quote ? quote.id : null, p_redeem: t.pts,
      p_client_ref: ref, p_made_at: new Date().toISOString(),
    };
    const { data, error } = navigator.onLine ? await supabase.rpc('create_bill', args) : { error: new Error('Failed to fetch') };
    setBusy(false);
    if (error && isNetErr(error)) {
      enqueue(args, { total: t.total, name: name || '', phone: p });
      toast('No internet: bill saved on this phone. It will be sent when you\'re back online.');
      nav('/', { replace: true });
      return;
    }
    if (error) { setErr(friendly(error)); return; }
    if (agree && p) await supabase.from('customers').update({ consent_at: new Date().toISOString(), consent_via: 'counter' }).eq('store_id', store.id).eq('phone', p).is('consent_at', null);
    toast(`Bill #${data[0].bill_no} saved`);
    nav(`/bill/${data[0].bill_id}${mode === 'UPI' && store.upi_id ? '?qr=1' : ''}`, { replace: true });
  }

  if (!products) return <Loading />;
  return (
    <>
      {gold && <GoldItem store={store} onAdd={(it) => setCart((c) => [...c, it])} onClose={() => setGold(false)} />}
      {scan && <Scanner keepOpen title="Scan items" onCode={onScan} onClose={() => setScan(false)}
        doneText={cart.length ? `Done · ${cart.reduce((a, i) => a + i.qty, 0)} items · ${inr(t.total)}` : 'Done scanning'}
        info={cart.length > 0 && <div className="list" style={{ maxHeight: 180, overflowY: 'auto' }}>
          {cart.slice().reverse().slice(0, 6).map((i) => <div className="item" key={i.pid || i.name} style={{ cursor: 'default', padding: '6px 0' }}>
            <div className="grow small">{i.name}</div><span className="small">× {i.qty}</span><b className="small">{inr(i.price * i.qty)}</b>
          </div>)}
        </div>} />}
      <h2>{editId ? 'Edit bill' : job ? `Bill order #${job.job_no}` : quoteMode ? 'New quote' : quote ? `Bill quote #${quote.quote_no}` : 'New bill'}</h2>
      {quoteMode && <p className="note">A quote doesn't count as a sale. Send it to the customer, and turn it into a bill when they buy.</p>}
      {job && +job.advance > 0 && <p className="note">Advance of {inr(job.advance)} already paid, so collect {inr(Math.max(0, t.total - job.advance))} now.</p>}
      <div className="grid2">
        <label>{tr('Customer mobile')}<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder={tr('Leave empty for walk-in')} autoComplete="off" /></label>
        <label>{tr('Name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Customer name')} /></label>
      </div>
      {found && <p className="small mut" style={{ margin: '-8px 0 0' }}>
        {found.isNew ? tr("New customer: they'll be saved with this bill.")
          : `Returning customer · ${found.stats?.visits || 0} visits · spent ${inr(found.stats?.spent || 0)}${+found.stats?.credit_due ? ` · ${inr(found.stats.credit_due)} credit pending` : ''}${loy ? ` · ${found.points || 0} points` : ''}`}
      </p>}

      <section style={{ display: 'grid', gap: 8 }}>
        <h3>{tr('Tap to add')}</h3>
        {products.length > 0 && <form className="row" onSubmit={findEnter} style={{ gap: 8 }}>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={tr('Search, or use a barcode scanner')} aria-label="Search products or type a barcode" autoComplete="off" style={{ flex: 1 }} />
          <button type="button" className="btn ghost fixed" onClick={() => setScan(true)}>{tr('Scan')}</button>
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
          <input value={custom.n} onChange={(e) => setCustom({ ...custom, n: e.target.value })} placeholder={tr('Other item')} aria-label="Item name" required />
          <input value={custom.p} onChange={(e) => setCustom({ ...custom, p: e.target.value })} type="number" step="0.01" min="0" inputMode="decimal" placeholder={tr('Price')} aria-label="Price incl. GST" required />
          <select value={custom.g} onChange={(e) => setCustom({ ...custom, g: e.target.value })} aria-label="GST rate">{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select>
          <button className="btn ghost">{tr('Add')}</button>
        </form>
        {(store.packs || []).includes('gold') && <button className="btn ghost" onClick={() => setGold(true)}>Gold item or old-gold exchange</button>}
      </section>

      <div className="cart">
        {cart.map((i, k) => (
          <div className="line" key={k}>
            <div><div>{i.name}</div><div className="small mut">{inr(i.price)} · GST {i.gst_rate}%{(() => { const p = i.pid && products.find((x) => x.id === i.pid); return p && p.stock != null && i.qty > +p.stock && !editId ? ` · only ${+p.stock} in stock` : ''; })()}</div></div>
            <div className="qty"><button onClick={() => bump(k, -1)} aria-label="One less">−</button><span>{i.qty}</span><button onClick={() => bump(k, 1)} aria-label="One more">+</button></div>
            <b>{inr(i.price * i.qty)}</b>
          </div>
        ))}
        {!cart.length && <p className="empty">{tr('No items yet.')}</p>}
      </div>

      <div className="grid2">
        <label>{tr('Discount (₹)')}<input value={disc} onChange={(e) => setDisc(e.target.value)} type="number" min="0" inputMode="decimal" /></label>
        {!editId && !quoteMode && <label>{tr('Offer or referral code')}<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={tr('Optional')} autoComplete="off" />
          {codeInfo && <span className="small" style={{ color: codeInfo.kind === 'offer' || codeInfo.ok ? 'var(--good)' : 'var(--warn)' }}>
            {codeInfo.kind === 'offer' ? `Offer: ${codeInfo.name}` : codeInfo.kind === 'referral' ? (codeInfo.ok ? `Referred by ${codeInfo.from}: ${inr(codeInfo.discount)} off` : codeInfo.why) : codeInfo.why || 'No offer or referral with this code'}
          </span>}
        </label>}
        {quoteMode && <label>Quote valid for (days)<input value={days} onChange={(e) => setDays(e.target.value)} type="number" min="1" max="90" inputMode="numeric" /></label>}
        {!editId && found && (found.isNew || (!found.consent_at && !found.opted_out)) && (
          <label className="sw"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Agrees to get offers on WhatsApp</label>
        )}
        {loy && !editId && !quoteMode && found?.points >= Math.max(loy.min, 1) && (
          <label className="sw"><input type="checkbox" checked={usePts} onChange={(e) => setUsePts(e.target.checked)} /> Use {found.points} points ({inr(found.points * loy.val)} off)</label>
        )}
        <div style={{ display: 'grid', gap: 4 }}>
          {!quoteMode && <span className="small mut">{tr('Payment')}</span>}
          {!quoteMode && <div className="seg">{['Cash', 'UPI', 'Card', 'Credit'].map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{tr(m)}</button>)}</div>}
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="total">
        <div>
          <div className="small mut">{t.off ? `After ${inr(t.off)} off${t.pts ? ` (${t.pts} points)` : ''} · ` : ''}{tr('incl. GST')} {inr(t.gst)}</div>
          {loy && !editId && !quoteMode && tenDigits(phone).length === 10 && <div className="small mut">Earns {Math.floor(t.total / loy.per)} points</div>}
          <div className="big">{inr(t.total)}</div>
        </div>
        <button className="btn" onClick={save} disabled={!cart.length || busy}>{busy ? tr('Saving…') : editId ? 'Save changes' : quoteMode ? 'Save quote' : tr('Save bill')}</button>
      </div>
    </>
  );
}
