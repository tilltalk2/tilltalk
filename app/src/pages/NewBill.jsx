import { useSimple } from '../lib/useui.js';
import { FreeBanner, refreshFree } from '../lib/freeplan.jsx';
import { t as tr } from '../lib/i18n.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, GST_RATES, localDate } from '../lib/format.js';
import { Loading } from '../lib/ui.jsx';
import { ORDER_GST } from './Orders.jsx';
import Scanner from '../lib/Scanner.jsx';
import { GoldItem } from './Packs.jsx';
import { VariantPicker, WeightDialog, unitOf, fmtQty } from '../lib/pickers.jsx';
import { newRef, enqueue, isNetErr, saveProducts, loadProducts } from '../lib/offline.js';
import { useAddons } from '../lib/addons.jsx';

const r2 = (x) => Math.round(+x * 100) / 100;
const isVoucher = (c) => /^GV[0-9A-F]{8}$/.test(c);

// Make a new bill, or edit one (/bill/:id/edit, owner/manager only).
const PAYIC = { Cash: '💵', UPI: '📱', Card: '💳', Credit: '📒', Split: '➗' };

export default function NewBill() {
  const simple = useSimple();
  const [more, setMore] = useState(false);
  useEffect(() => { document.documentElement.classList.toggle('showadv', more); return () => document.documentElement.classList.remove('showadv'); }, [more]);
  const { store, role } = useSession();
  const manager = role === 'owner' || role === 'manager';
  const { id: editId } = useParams();
  const [qs] = useSearchParams();
  const jobId = !editId ? qs.get('job') : null;
  const quoteMode = !editId && qs.get('quote') === 'new';
  const quoteId = !editId && qs.get('quote') && qs.get('quote') !== 'new' ? qs.get('quote') : null;
  const [tabId, setTabId] = useState(!editId ? qs.get('tab') : null);
  const deliveryId = !editId ? qs.get('delivery') : null;
  const webId = !editId ? qs.get('web') : null;
  const addons = useAddons();
  const [ws, setWs] = useState(false);          // wholesale prices on this bill
  const [serialFor, setSerialFor] = useState(null);   // product waiting for its serial number
  const [checkins, setCheckins] = useState([]);       // customers who scanned the counter QR
  const [checkinId, setCheckinId] = useState(null);
  const [quote, setQuote] = useState(null);
  const [days, setDays] = useState('15');
  const [codeInfo, setCodeInfo] = useState(null);
  const [usePts, setUsePts] = useState(false);
  const [useWallet, setUseWallet] = useState(false);
  const [agree, setAgree] = useState(false);
  const loy = store.settings?.loyalty?.on ? { per: +store.settings.loyalty.earn_per || 100, val: +store.settings.loyalty.point_value || 1, min: +store.settings.loyalty.min_redeem || 0 } : null;
  const [job, setJob] = useState(null);
  const nav = useNavigate();
  const [products, setProducts] = useState(null);
  const [pkgs, setPkgs] = useState([]);
  const [held, setHeld] = useState([]);
  const [cart, setCart] = useState([]);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [found, setFound] = useState(null);
  const [disc, setDisc] = useState('');
  const [mode, setMode] = useState('Cash');
  const [split, setSplit] = useState({ Cash: '', UPI: '', Card: '' });
  const [code, setCode] = useState('');
  const [custom, setCustom] = useState({ n: '', p: '', q: '1', g: '5' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [find, setFind] = useState('');
  const [scan, setScan] = useState(false);
  const [gold, setGold] = useState(false);
  const [group, setGroup] = useState(null);       // product group to pick a size/colour from
  const [weigh, setWeigh] = useState(null);       // { p, k } loose item to weigh (k = cart line to change)
  const [ask, setAsk] = useState(null);           // owner approval for a big discount
  const [ref] = useState(newRef);
  const cartRef = useRef(cart); cartRef.current = cart;

  useEffect(() => {
    supabase.from('products').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data, error }) => {
      if (error) { setProducts(loadProducts(store.id) || []); return; }
      setProducts(data || []); saveProducts(store.id, data || []);
    });
    if (!editId) {
      supabase.from('packages').select('*').eq('store_id', store.id).eq('active', true).order('name').then(({ data }) => setPkgs(data || []));
      loadHeld();
    }
  }, [store.id]);
  useEffect(() => {
    if (editId) return;
    const look = () => supabase.from('checkins').select('id,name,phone,created_at').eq('store_id', store.id).is('used_at', null)
      .gte('created_at', new Date(Date.now() - 20 * 60000).toISOString()).order('created_at').then(({ data }) => setCheckins(data || []));
    look(); const tm = setInterval(look, 6000); return () => clearInterval(tm);
  }, [store.id]);
  const loadHeld = () => supabase.from('tabs').select('*').eq('store_id', store.id).eq('kind', 'hold').order('updated_at', { ascending: false }).then(({ data }) => setHeld(data || []));

  // Load the bill being edited
  useEffect(() => {
    if (!editId) return;
    supabase.from('bills').select('*, bill_items(*), customer:customers!bills_customer_id_fkey(name,phone)').eq('id', editId).single().then(({ data }) => {
      if (!data) return;
      setCart(data.bill_items.map((i) => ({ pid: i.product_id || undefined, name: i.name, price: +i.price, qty: +i.qty, gst_rate: +i.gst_rate, cost: i.cost, hsn: i.hsn, serial: i.serial || '', warranty_months: i.warranty_months || undefined, custom: true })));
      setDisc(+data.discount ? String(+data.discount) : '');
      setMode(data.payment_mode);
      if (data.split) setSplit({ Cash: String(+data.split.Cash || ''), UPI: String(+data.split.UPI || ''), Card: String(+data.split.Card || '') });
      if (data.customer) { setPhone(data.customer.phone); setName(data.customer.name); }
      setJob({ advance: +data.advance, edit: true });
    });
  }, [editId]);

  // A held bill or a restaurant table
  useEffect(() => {
    if (!tabId) return;
    supabase.from('tabs').select('*').eq('id', tabId).maybeSingle().then(({ data }) => {
      if (!data) { setTabId(null); return; }
      setCart((data.items || []).map((i) => ({ ...i })));
      setPhone(data.customer_phone || ''); setName(data.customer_name || '');
    });
  }, [tabId]);

  // Bill an order from the online shop page
  useEffect(() => {
    if (!webId) return;
    supabase.from('web_orders').select('*').eq('id', webId).maybeSingle().then(({ data }) => {
      if (!data) return;
      setCart(data.items.map((i) => ({ pid: i.product_id || undefined, name: i.name, price: +i.price, qty: +i.qty, gst_rate: +(i.gst_rate ?? 5) })));
      setPhone(data.phone); setName(data.name);
    });
  }, [webId]);

  // Bill a home delivery order
  useEffect(() => {
    if (!deliveryId) return;
    supabase.from('deliveries').select('*').eq('id', deliveryId).maybeSingle().then(({ data }) => {
      if (!data) return;
      setCart(data.items.map((i) => ({ pid: i.product_id || undefined, name: i.name, price: +i.price, qty: +i.qty, gst_rate: +(i.gst_rate ?? 5) })));
      setPhone(data.phone); setName(data.name);
    });
  }, [deliveryId]);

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

  // What a typed code means (gift voucher, offer or referral), checked as it's typed
  useEffect(() => {
    const c = code.trim();
    if (!c || editId) { setCodeInfo(null); return; }
    let live = true;
    const tm = setTimeout(() => {
      if (isVoucher(c)) supabase.rpc('check_voucher', { p_store: store.id, p_code: c }).then(({ data }) => live && setCodeInfo(data ? { ...data, kind: 'voucher' } : null));
      else supabase.rpc('check_code', { p_store: store.id, p_code: c, p_phone: tenDigits(phone) || null }).then(({ data }) => live && setCodeInfo(data));
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [code, phone, store.id]);

  // Look up the customer as the mobile number is typed
  useEffect(() => {
    const p = tenDigits(phone);
    if (p.length !== 10) { setFound(null); return; }
    let live = true;
    supabase.from('customers').select('id,name,points,consent_at,opted_out,wallet,credit_limit,price_list').eq('store_id', store.id).eq('phone', p).maybeSingle().then(async ({ data }) => {
      if (!live) return;
      if (!data) { setFound({ isNew: true }); return; }
      const [{ data: st }, { data: cps }] = await Promise.all([
        supabase.from('customer_stats').select('*').eq('customer_id', data.id).maybeSingle(),
        supabase.from('customer_packages').select('*').eq('customer_id', data.id).gt('discount_pct', 0),
      ]);
      if (!live) return;
      const today = localDate();
      const member = (cps || []).filter((c) => !c.ends_on || c.ends_on >= today).sort((a, b) => b.discount_pct - a.discount_pct)[0] || null;
      setFound({ ...data, stats: st, member });
      if (data.price_list === 'wholesale' && !editId) setWs(true);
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
    const adv = job ? Math.min(+job.advance || 0, Math.max(total, 0)) : 0;
    const wallet = !editId && !quoteMode && useWallet && +found?.wallet > 0 ? r2(Math.min(+found.wallet, Math.max(total - adv, 0))) : 0;
    const voucher = !editId && !quoteMode && codeInfo?.kind === 'voucher' && codeInfo.ok ? r2(Math.min(+codeInfo.balance, Math.max(total - adv - wallet, 0))) : 0;
    const due = r2(Math.max(total - adv - wallet - voucher, 0));
    return { sub, d, ref, pts, off: Math.min(off, sub), total, gst, adv, wallet, voucher, due };
  }, [cart, disc, codeInfo, usePts, useWallet, found, loy?.val, job]);

  // Split: Cash and Card typed, UPI takes the rest
  const sp = { Cash: +split.Cash || 0, UPI: +split.UPI || 0, Card: +split.Card || 0 };
  const spLeft = r2(t.due - sp.Cash - sp.UPI - sp.Card);
  const setPart = (k) => (e) => {
    const v = e.target.value;
    setSplit((s) => {
      const n = { ...s, [k]: v };
      if (k !== 'UPI') n.UPI = String(Math.max(0, r2(t.due - (+n.Cash || 0) - (+n.Card || 0))) || '');
      return n;
    });
  };
  useEffect(() => { if (mode === 'Split' && !split.Cash && !split.UPI && !split.Card) setSplit({ Cash: String(t.due || ''), UPI: '', Card: '' }); }, [mode]);

  // Owner approval for a discount bigger than staff may give
  const cap = store.settings?.staff_max_disc_pct;
  const pct = t.sub > 0 ? (t.d / t.sub) * 100 : 0;
  const needAsk = !manager && !quoteMode && cap != null && cap !== '' && t.d > 0 && pct > +cap + 0.001;
  const approved = needAsk && ask?.status === 'yes' && +ask.amount >= t.d - 0.005;
  useEffect(() => {
    if (!ask || ask.status !== 'waiting') return;
    const tm = setInterval(() => supabase.from('discount_asks').select('*').eq('id', ask.id).maybeSingle().then(({ data }) => data && setAsk(data)), 4000);
    return () => clearInterval(tm);
  }, [ask?.id, ask?.status]);
  async function askOwner() {
    const { data, error } = await supabase.rpc('ask_discount', { p_store: store.id, p_amount: r2(t.d), p_bill_value: r2(t.sub), p_note: name ? `for ${name}` : '' });
    if (error) { toast(friendly(error)); return; }
    setAsk({ id: data, status: 'waiting', amount: r2(t.d) });
    toast('Asked the owner. Keep this screen open.');
  }

  // Credit limit
  const limit = found && !found.isNew ? (found.credit_limit ?? store.settings?.credit_limit ?? null) : (store.settings?.credit_limit ?? null);
  const owes = +found?.stats?.credit_due || 0;
  const overLimit = mode === 'Credit' && limit != null && limit !== '' && tenDigits(phone).length === 10 && owes + t.due > +limit + 0.005;

  const wsOn = ws && addons.has('wholesale');
  const priceOf = (p) => (wsOn && p.wholesale_price != null ? +p.wholesale_price : +p.price);
  useEffect(() => {
    if (!products || editId) return;
    setCart((c) => c.map((i) => { const p = i.pid && products.find((x) => x.id === i.pid); return p && !i.custom ? { ...i, price: priceOf(p) } : i; }));
  }, [wsOn]);
  const lineFor = (p, qty = 1) => ({ pid: p.id, name: p.name, price: priceOf(p), qty, gst_rate: +p.gst_rate, cost: p.cost, hsn: p.hsn || '', unit: p.loose ? unitOf(p) : undefined, loose: p.loose || undefined, warranty_months: addons.has('warranty') ? p.warranty_months || undefined : undefined });
  const addQty = (p, qty) => setCart((c) => {
    const ix = c.findIndex((i) => i.pid === p.id);
    if (ix >= 0) return c.map((i, k) => (k === ix ? { ...i, qty: Math.round((i.qty + qty) * 1000) / 1000 } : i));
    return [...c, lineFor(p, qty)];
  });
  const needSerial = (p) => p.track_serial && addons.has('warranty');
  const add = (p) => (p.loose ? setWeigh({ p }) : needSerial(p) ? setSerialFor(p) : addQty(p, 1));
  const addSerial = (p, serial) => setCart((c) => [...c, { ...lineFor(p, 1), serial }]);
  const tapGroup = (g) => setGroup(g);
  const bump = (k, by) => setCart((c) => c.map((i, j) => (j === k ? { ...i, qty: i.qty + by } : i)).filter((i) => i.qty > 0));
  const setLineQty = (k, q) => setCart((c) => c.map((i, j) => (j === k ? { ...i, qty: q } : i)).filter((i) => i.qty > 0));

  const byCode = (c) => products.find((p) => p.barcode && p.barcode.trim() === c.trim());
  function onScan(c) {
    const p = byCode(c);
    if (!p) return { ok: false, text: `Not found: ${c}. Add this barcode to a product in Settings → Products.` };
    if (p.loose) { setScan(false); setWeigh({ p }); return { ok: true, text: `${p.name}: enter the weight` }; }
    if (needSerial(p)) { setScan(false); setSerialFor(p); return { ok: true, text: `${p.name}: enter the serial number` }; }
    const have = cartRef.current.find((i) => i.pid === p.id)?.qty || 0;
    addQty(p, 1);
    return { ok: true, text: `✓ ${p.name}${p.variant ? ' ' + p.variant : ''} · ${inr(p.price)}${have ? ` (now ${have + 1})` : ''}` };
  }
  const fl = find.trim().toLowerCase();
  // Products that come in sizes/colours show as one chip until searched for
  const chips = useMemo(() => {
    if (!products) return [];
    if (fl) return products.filter((p) => p.name.toLowerCase().includes(fl) || (p.barcode || '').includes(fl) || (p.variant || '').toLowerCase().includes(fl)).map((p) => ({ p }));
    const out = [], seen = {};
    for (const p of products) {
      if (!p.group_name) { out.push({ p }); continue; }
      if (!seen[p.group_name]) { seen[p.group_name] = { g: p.group_name, items: [] }; out.push(seen[p.group_name]); }
      seen[p.group_name].items.push(p);
    }
    return out;
  }, [products, fl]);
  function findEnter(e) {
    e.preventDefault();
    if (!fl) return;
    const p = byCode(find) || (chips.length === 1 ? chips[0].p : null);
    if (p) { add(p); setFind(''); } else toast(chips.length > 1 ? 'Several products match. Tap the one you want.' : /^\d{6,}$/.test(fl) ? `No product has barcode ${find.trim()}. Add it in Settings → Products.` : 'No product matches.');
  }

  function addCustom(e) {
    e.preventDefault();
    const price = +custom.p;
    if (!custom.n.trim() || !(price >= 0)) return;
    setCart((c) => [...c, { name: custom.n.trim(), price, qty: Math.max(0.001, +custom.q || 1), gst_rate: +custom.g, custom: true }]);
    setCustom({ ...custom, n: '', p: '', q: '1' });
  }
  function addPkg(k) {
    if (cart.some((i) => i.pkg === k.id)) { toast('Already on the bill'); return; }
    setCart((c) => [...c, { name: `Package: ${k.name}`, price: +k.price, qty: 1, gst_rate: +k.gst_rate, pkg: k.id }]);
  }

  // Park this bill and serve the next customer
  async function hold() {
    if (!cart.length) return;
    const row = { store_id: store.id, kind: 'hold', label: (name || tenDigits(phone) || `Bill at ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`).slice(0, 40),
      customer_phone: tenDigits(phone), customer_name: name.trim(), items: cart, updated_at: new Date().toISOString() };
    const { error } = tabId
      ? await supabase.from('tabs').update({ items: row.items, customer_phone: row.customer_phone, customer_name: row.customer_name, updated_at: row.updated_at }).eq('id', tabId)
      : await supabase.from('tabs').insert(row);
    if (error) { toast(friendly(error)); return; }
    toast(qs.get('tab') ? 'Table saved' : 'Bill put on hold');
    if (qs.get('tab')) { nav(-1); return; }
    setCart([]); setPhone(''); setName(''); setDisc(''); setCode(''); setTabId(null); setMode('Cash'); setAsk(null);
    loadHeld();
  }
  // Pick up a held bill (the one on screen is held first, so nothing is lost)
  async function resume(h) {
    if (cart.length) await hold();
    setTabId(h.id);
  }

  async function save() {
    setErr('');
    const p = tenDigits(phone);
    if (p && p.length !== 10) { setErr('Enter a 10-digit mobile number, or leave it empty for a walk-in.'); return; }
    if (mode === 'Credit' && !p) { setErr('Credit bills need the customer\'s mobile number.'); return; }
    if (quoteMode && !p) { setErr('Add the customer\'s mobile number to make a quote.'); return; }
    if (cart.some((i) => i.pkg) && !p) { setErr('Add the customer\'s mobile number to sell a package.'); return; }
    if (mode === 'Split' && Math.abs(spLeft) >= 0.01) { setErr(`The parts must add up to ${inr(t.due)}. ${spLeft > 0 ? `${inr(spLeft)} more to enter.` : `${inr(-spLeft)} too much.`}`); return; }
    if (needAsk && !approved) { setErr(`Discounts above ${cap}% need the owner's yes. Tap “Ask owner”.`); return; }
    if (overLimit && !manager) { setErr(`Credit limit is ${inr(limit)} and they already owe ${inr(owes)}. Take payment now, or ask the owner.`); return; }
    setBusy(true);
    const items = cart.map(({ pid, name, price, qty, gst_rate, cost, hsn, serial, warranty_months }) => ({ name, price, qty, gst_rate, cost: cost ?? '', product_id: pid || '', hsn: hsn || '', serial: serial || '', warranty_months: warranty_months || '' }));
    const splitArg = mode === 'Split' ? sp : null;
    if (editId) {
      const { error } = await supabase.rpc('edit_bill', { p_bill: editId, p_items: items, p_discount: t.d, p_mode: mode, p_customer_phone: p || null, p_customer_name: name || null, p_split: splitArg });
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
    const isV = codeInfo?.kind === 'voucher';
    const args = {
      p_store: store.id, p_items: items, p_discount: t.d, p_mode: mode,
      p_customer_phone: p || null, p_customer_name: name || null, p_offer_code: !isV && code.trim() ? code.trim() : null,
      p_job: job && !job.edit ? job.id : null, p_quote: quote ? quote.id : null, p_redeem: t.pts,
      p_client_ref: ref, p_made_at: new Date().toISOString(),
      p_split: splitArg, p_wallet: t.wallet, p_voucher: isV ? code.trim() : null, p_voucher_amt: t.voucher,
      p_approval: needAsk && approved ? ask.id : null,
    };
    const { data, error } = navigator.onLine ? await supabase.rpc('create_bill', args) : { error: new Error('Failed to fetch') };
    setBusy(false);
    if (error && isNetErr(error)) {
      if (cart.some((i) => i.pkg)) { setErr('Selling a package needs internet. Try again when you\'re online.'); return; }
      enqueue(args, { total: t.total, name: name || '', phone: p });
      if (tabId) supabase.from('tabs').delete().eq('id', tabId);
      toast('No internet: bill saved on this phone. It will be sent when you\'re back online.');
      nav('/', { replace: true });
      return;
    }
    if (error) { setErr(friendly(error)); return; }
    const bid = data[0].bill_id;
    if (agree && p) await supabase.from('customers').update({ consent_at: new Date().toISOString(), consent_via: 'counter' }).eq('store_id', store.id).eq('phone', p).is('consent_at', null);
    for (const i of cart.filter((x) => x.pkg)) {
      const { error: e2 } = await supabase.rpc('give_package', { p_bill: bid, p_package: i.pkg });
      if (e2) toast(friendly(e2));
    }
    if (tabId) await supabase.from('tabs').delete().eq('id', tabId);
    if (deliveryId) await supabase.from('deliveries').update({ bill_id: bid }).eq('id', deliveryId);
    if (webId) await supabase.rpc('web_order_set', { p_order: webId, p_status: 'billed', p_bill: bid });
    const ck = checkinId || checkins.find((x) => x.phone === p)?.id;
    if (ck) await supabase.from('checkins').update({ used_at: new Date().toISOString() }).eq('id', ck);
    toast(`Bill #${data[0].bill_no} saved`);
    refreshFree(store.id);
    const qr = store.upi_id && ((mode === 'UPI' && t.due > 0) || (mode === 'Split' && sp.UPI > 0));
    nav(`/bill/${bid}${qr ? '?qr=1' : ''}`, { replace: true });
  }

  if (!products) return <Loading />;
  const prodOf = (i) => i.pid && products.find((x) => x.id === i.pid);
  const title = editId ? 'Edit bill' : job ? `Bill order #${job.job_no}` : quoteMode ? 'New quote' : quote ? `Bill quote #${quote.quote_no}` : tabId && qs.get('tab') ? 'Bill table' : 'New bill';
  return (
    <>
      {gold && <GoldItem store={store} onAdd={(it) => setCart((c) => [...c, it])} onClose={() => setGold(false)} />}
      {serialFor && <SerialDialog p={serialFor} onAdd={(sn) => addSerial(serialFor, sn)} onClose={() => setSerialFor(null)} />}
      {group && <VariantPicker group={group.g} items={group.items} onPick={add} onClose={() => setGroup(null)} />}
      {weigh && <WeightDialog product={weigh.p} qty={weigh.k != null ? cart[weigh.k]?.qty : null}
        onDone={(q) => (weigh.k != null ? setLineQty(weigh.k, q) : addQty(weigh.p, q))} onClose={() => setWeigh(null)} />}
      {scan && <Scanner keepOpen title="Scan items" onCode={onScan} onClose={() => setScan(false)}
        doneText={cart.length ? `Done · ${cart.reduce((a, i) => a + (i.loose ? 1 : i.qty), 0)} items · ${inr(t.total)}` : 'Done scanning'}
        info={cart.length > 0 && <div className="list" style={{ maxHeight: 180, overflowY: 'auto' }}>
          {cart.slice().reverse().slice(0, 6).map((i, k) => <div className="item" key={(i.pid || i.name) + k} style={{ cursor: 'default', padding: '6px 0' }}>
            <div className="grow small">{i.name}</div><span className="small">× {fmtQty(i.qty)}</span><b className="small">{inr(i.price * i.qty)}</b>
          </div>)}
        </div>} />}
      <h2>{title}</h2>
      {!editId && !quoteMode && <FreeBanner storeId={store.id} compact />}
      {!editId && !quoteMode && held.filter((h) => h.id !== tabId).length > 0 && (
        <div className="chips" aria-label="Bills on hold">
          <span className="small mut" style={{ alignSelf: 'center' }}>On hold:</span>
          {held.filter((h) => h.id !== tabId).map((h) => (
            <button key={h.id} className="chip" onClick={() => resume(h)}>{h.label}<b>{inr((h.items || []).reduce((a, i) => a + i.price * i.qty, 0))}</b></button>
          ))}
        </div>
      )}
      {!editId && !quoteMode && checkins.length > 0 && !tenDigits(phone) && (
        <div className="chips" aria-label="Customers who scanned the counter QR">
          <span className="small mut" style={{ alignSelf: 'center' }}>Scanned at counter:</span>
          {checkins.map((c) => <button key={c.id} className="chip" onClick={() => { setPhone(c.phone); setName(/^Customer \d/.test(c.name) ? '' : c.name); setCheckinId(c.id); }}>{/^Customer \d/.test(c.name) ? 'Customer' : c.name}<b>…{c.phone.slice(-4)}</b></button>)}
        </div>
      )}
      {quoteMode && <p className="note">A quote doesn't count as a sale. Send it to the customer, and turn it into a bill when they buy.</p>}
      {job && !job.edit && +job.advance > 0 && <p className="note">Advance of {inr(job.advance)} already paid, so collect {inr(Math.max(0, t.total - job.advance))} now.</p>}
      <div className="grid2">
        <label>{tr('Customer mobile')}<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder={tr('Leave empty for walk-in')} autoComplete="off" /></label>
        <label>{tr('Name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Customer name')} /></label>
      </div>
      {found && <p className="small mut" style={{ margin: '-8px 0 0' }}>
        {found.isNew ? tr("New customer: they'll be saved with this bill.")
          : `Returning customer · ${found.stats?.visits || 0} visits · spent ${inr(found.stats?.spent || 0)}${+found.stats?.credit_due ? ` · ${inr(found.stats.credit_due)} credit pending` : ''}${loy ? ` · ${found.points || 0} points` : ''}${+found.wallet > 0 ? ` · ${inr(found.wallet)} in wallet` : ''}`}
      </p>}
      {addons.has('wholesale') && !quoteMode && (found?.price_list === 'wholesale' || manager) && products.some((p) => p.wholesale_price != null) && (
        <label className="sw adv"><input type="checkbox" checked={ws} onChange={(e) => setWs(e.target.checked)} /> Wholesale prices{found?.price_list === 'wholesale' ? ' (wholesale customer)' : ''}</label>
      )}
      {found?.member && !editId && (
        <div className="note" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>Member: {found.member.name} · {+found.member.discount_pct}% off</span>
          {t.sub > 0 && <button className="chip" onClick={() => setDisc(String(r2((t.sub * found.member.discount_pct) / 100)))}>Give {inr(r2((t.sub * found.member.discount_pct) / 100))} off</button>}
        </div>
      )}

      <section style={{ display: 'grid', gap: 8 }}>
        <h3>{tr('Tap to add')}</h3>
        {products.length > 0 && <form className="row" onSubmit={findEnter} style={{ gap: 8 }}>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={tr('Search, or use a barcode scanner')} aria-label="Search products or type a barcode" autoComplete="off" style={{ flex: 1 }} />
          <button type="button" className="btn ghost fixed" onClick={() => setScan(true)}>{tr('Scan')}</button>
        </form>}
        <div className="chips">
          {chips.slice(0, 80).map((c) => {
            if (c.g) {
              const lo = Math.min(...c.items.map((p) => +p.price)), hi = Math.max(...c.items.map((p) => +p.price));
              const st = c.items.every((p) => p.stock != null) ? c.items.reduce((a, p) => a + Math.max(0, +p.stock), 0) : null;
              return <button key={'g:' + c.g} className={'chip' + (st === 0 ? ' out' : '')} onClick={() => tapGroup(c)}>{c.g} ▸<b>{lo === hi ? inr(lo) : `${inr(lo)}–${inr(hi)}`}</b><span className="st">{c.items.length} options{st != null ? ` · ${st} left` : ''}</span></button>;
            }
            const p = c.p;
            const st = p.stock == null ? null : +p.stock;
            const low = st != null && p.low_at != null && st <= +p.low_at;
            return <button key={p.id} className={'chip' + (low ? ' low' : '') + (st != null && st <= 0 ? ' out' : '')} onClick={() => add(p)}>{p.name}<b>{inr(p.price)}{p.loose ? `/${unitOf(p)}` : ''}</b>{st != null && <span className="st">{st <= 0 ? 'Out of stock' : `${fmtQty(st)} ${p.loose ? unitOf(p) : ''} left`}</span>}</button>;
          })}
          {products.length > 0 && !chips.length && <span className="small mut">No product matches “{find}”.</span>}
          {!products.length && <span className="small mut">Add your products in Settings.</span>}
        </div>
        {!editId && !quoteMode && pkgs.length > 0 && <div className="chips">
          <span className="small mut" style={{ alignSelf: 'center' }}>Packages:</span>
          {pkgs.map((k) => <button key={k.id} className="chip" onClick={() => addPkg(k)}>{k.name}<b>{inr(k.price)}</b></button>)}
        </div>}
        <form className="row3" onSubmit={addCustom}>
          <input value={custom.n} onChange={(e) => setCustom({ ...custom, n: e.target.value })} placeholder={tr('Other item')} aria-label="Item name" required />
          <input value={custom.p} onChange={(e) => setCustom({ ...custom, p: e.target.value })} type="number" step="0.01" min="0" inputMode="decimal" placeholder={tr('Price')} aria-label="Price incl. GST" required />
          <select className="adv" value={custom.g} onChange={(e) => setCustom({ ...custom, g: e.target.value })} aria-label="GST rate">{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select>
          <button className="btn ghost">{tr('Add')}</button>
        </form>
        {(store.packs || []).includes('gold') && <button className="btn ghost" onClick={() => setGold(true)}>Gold item or old-gold exchange</button>}
      </section>

      <div className="cart">
        {cart.map((i, k) => {
          const p = prodOf(i);
          return (
            <div className="line" key={k}>
              <div><div>{i.name}</div><div className="small mut">{i.serial ? `SN ${i.serial} · ` : ''}{inr(i.price)}{i.loose ? `/${i.unit}` : ''} · GST {i.gst_rate}%{p && p.stock != null && i.qty > +p.stock && !editId ? ` · only ${fmtQty(p.stock)} in stock` : ''}</div></div>
              {i.loose
                ? <button className="chip" onClick={() => setWeigh({ p: p || { ...i, unit: i.unit }, k })} aria-label="Change quantity">{fmtQty(i.qty)} {i.unit}</button>
                : <div className="qty"><button onClick={() => bump(k, -1)} aria-label="One less">−</button><span>{fmtQty(i.qty)}</span><button onClick={() => bump(k, 1)} aria-label="One more" disabled={!!i.pkg}>+</button></div>}
              <b>{inr(i.price * i.qty)}</b>
            </div>
          );
        })}
        {!cart.length && <p className="empty">{tr('No items yet.')}</p>}
      </div>

      <div className="grid2">
        {simple && <button type="button" className="chip moreopt" onClick={() => setMore(!more)} aria-expanded={more}>{more ? '▴ Fewer options' : '▾ Discount and more'}</button>}
        <label className="adv">{tr('Discount (₹)')}<input value={disc} onChange={(e) => { setDisc(e.target.value); if (ask && ask.status !== 'waiting') setAsk(null); }} type="number" min="0" inputMode="decimal" /></label>
        {!editId && !quoteMode && <label className="adv">{tr('Offer or referral code')}<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Offer, referral or gift voucher" autoComplete="off" />
          {codeInfo && <span className="small" style={{ color: codeInfo.kind === 'offer' || codeInfo.ok ? 'var(--good)' : 'var(--warn)' }}>
            {codeInfo.kind === 'voucher' ? (codeInfo.ok ? `Gift voucher: ${inr(codeInfo.balance)} left${codeInfo.for ? ` (for ${codeInfo.for})` : ''}` : codeInfo.why)
              : codeInfo.kind === 'offer' ? `Offer: ${codeInfo.name}` : codeInfo.kind === 'referral' ? (codeInfo.ok ? `Referred by ${codeInfo.from}: ${inr(codeInfo.discount)} off` : codeInfo.why) : codeInfo.why || 'No offer or referral with this code'}
          </span>}
        </label>}
        {quoteMode && <label>Quote valid for (days)<input value={days} onChange={(e) => setDays(e.target.value)} type="number" min="1" max="90" inputMode="numeric" /></label>}
        {needAsk && (
          <div className="card" style={{ borderColor: approved ? 'var(--good)' : 'var(--warn)', gridColumn: '1 / -1' }}>
            {approved ? <b style={{ color: 'var(--good)' }}>Approved by {ask.decided_by_name || 'the owner'}: up to {inr(ask.amount)} off</b>
              : ask?.status === 'waiting' ? <span>Waiting for the owner to say yes to {inr(ask.amount)} off…</span>
              : <>
                {ask?.status === 'no' && <b style={{ color: 'var(--warn)' }}>The owner said no.</b>}
                <span className="small">You can give up to {cap}% off. {inr(t.d)} is {Math.round(pct)}%, so the owner needs to say yes.</span>
                <button className="btn ghost" onClick={askOwner}>Ask owner</button>
              </>}
          </div>
        )}
        {!editId && found && (found.isNew || (!found.consent_at && !found.opted_out)) && (
          <label className="sw"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Agrees to get offers on WhatsApp</label>
        )}
        {loy && !editId && !quoteMode && found?.points >= Math.max(loy.min, 1) && (
          <label className="sw"><input type="checkbox" checked={usePts} onChange={(e) => setUsePts(e.target.checked)} /> Use {found.points} points ({inr(found.points * loy.val)} off)</label>
        )}
        {!editId && !quoteMode && +found?.wallet > 0 && (
          <label className="sw"><input type="checkbox" checked={useWallet} onChange={(e) => setUseWallet(e.target.checked)} /> Pay from wallet ({inr(found.wallet)} there)</label>
        )}
        <div style={{ display: 'grid', gap: 4 }}>
          {!quoteMode && <span className="small mut">{tr('Payment')}</span>}
          {!quoteMode && <div className="seg">{['Cash', 'UPI', 'Card', 'Credit', 'Split'].map((m) => <button key={m} className={(mode === m ? 'on' : '') + (m === 'Split' || m === 'Card' ? ' adv' : '')} onClick={() => setMode(m)}>{simple && <span aria-hidden="true">{PAYIC[m]} </span>}{m === 'Split' ? 'Split' : tr(m)}</button>)}</div>}
        </div>
      </div>
      {mode === 'Split' && !quoteMode && (
        <div className="card">
          <b>Split {inr(t.due)}</b>
          <div className="row3">
            {['Cash', 'UPI', 'Card'].map((k) => <label key={k}>{k} (₹)<input value={split[k]} onChange={setPart(k)} type="number" min="0" step="0.01" inputMode="decimal" /></label>)}
          </div>
          <span className="small" style={{ color: Math.abs(spLeft) < 0.01 ? 'var(--good)' : 'var(--warn)' }}>
            {Math.abs(spLeft) < 0.01 ? 'Adds up ✓' : spLeft > 0 ? `${inr(spLeft)} more to enter` : `${inr(-spLeft)} too much`}
          </span>
        </div>
      )}
      {overLimit && <p className="err">Over the credit limit: they owe {inr(owes)}, limit {inr(limit)}.{manager ? ' You can still save; the owner will be told.' : ' Take payment now, or ask the owner.'}</p>}
      {err && <p className="err">{err}</p>}
      <div className="total">
        <div>
          <div className="small mut">{t.off ? `After ${inr(t.off)} off${t.pts ? ` (${t.pts} points)` : ''} · ` : ''}{tr('incl. GST')} {inr(t.gst)}</div>
          {(t.wallet > 0 || t.voucher > 0) && <div className="small mut">{t.wallet > 0 ? `Wallet ${inr(t.wallet)} · ` : ''}{t.voucher > 0 ? `Voucher ${inr(t.voucher)} · ` : ''}Collect {inr(t.due)}</div>}
          {loy && !editId && !quoteMode && tenDigits(phone).length === 10 && <div className="small mut">Earns {Math.floor(t.total / loy.per)} points</div>}
          <div className="big">{inr(t.total)}</div>
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          {!editId && !quoteMode && cart.length > 0 && <button className="btn ghost" onClick={hold} disabled={busy}>{qs.get('tab') ? 'Save table' : 'Hold'}</button>}
          <button className="btn" onClick={save} disabled={!cart.length || busy}>{busy ? tr('Saving…') : editId ? 'Save changes' : quoteMode ? 'Save quote' : tr('Save bill')}</button>
        </div>
      </div>
    </>
  );
}

// Serial / IMEI for each unit sold (one line per unit).
function SerialDialog({ p, onAdd, onClose }) {
  const [v, setV] = useState('');
  const [n, setN] = useState(0);
  function go(e) {
    e.preventDefault();
    const sn = v.trim().toUpperCase();
    if (sn.length < 3) return;
    onAdd(sn); setN(n + 1); setV('');
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Serial number for ${p.name}`}>
      <form className="card" onSubmit={go}>
        <h3>{p.name}</h3>
        <label>IMEI / serial number<input value={v} onChange={(e) => setV(e.target.value)} autoFocus autoComplete="off" maxLength={60} placeholder="Type or use a barcode scanner" /></label>
        {p.warranty_months && <span className="small mut">Warranty: {p.warranty_months} months from today</span>}
        {n > 0 && <span className="small" style={{ color: 'var(--good)' }}>{n} added. Enter the next one, or tap Done.</span>}
        <div className="row"><button className="btn">Add</button><button type="button" className="btn ghost" onClick={onClose}>Done</button></div>
      </form>
    </div>
  );
}
