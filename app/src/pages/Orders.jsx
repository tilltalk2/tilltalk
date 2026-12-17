import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, localDate, waLink } from '../lib/format.js';
import { fetchAll, logSend, DAY, daysBetween, firstName } from '../lib/data.js';
import { Back, Loading, Icon, Confirm } from '../lib/ui.jsx';

export const STAGES = ['Received', 'In progress', 'Ready', 'Delivered'];
// GST rate used when an order is billed, by shop type (stores can change it on the bill).
export const ORDER_GST = { Tailor: 5, Clothing: 5, Laundry: 18, 'Repair shop': 18, Bakery: 5, Electronics: 18 };
const HINT = { Tailor: '2 shirts stitching', Laundry: '5 kg wash and iron', 'Repair shop': 'Redmi Note 12 screen', Bakery: '1 kg chocolate cake' };

export const dueText = (d) => {
  const n = daysBetween(Date.now(), new Date(d + 'T12:00:00'));
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? '1 day late' : n < 0 ? `${-n} days late` : `in ${n} days`;
};

export default function Orders() {
  const { store, user } = useSession();
  const nav = useNavigate();
  const [jobs, setJobs] = useState(null);
  const [tab, setTab] = useState('open');
  const [f, setF] = useState({ phone: '', name: '', title: '', details: '', due: localDate(Date.now() + 3 * DAY), total: '', advance: '0', via: 'Cash' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchAll(() => supabase.from('jobs').select('*, customer:customers(name,phone)').eq('store_id', store.id).order('created_at', { ascending: false }))
      .then(setJobs).catch((e) => { toast(friendly(e)); setJobs([]); });
  }, [store.id]);

  // Fill in the name of a returning customer
  useEffect(() => {
    const p = tenDigits(f.phone);
    if (p.length !== 10) return;
    supabase.from('customers').select('name').eq('store_id', store.id).eq('phone', p).maybeSingle()
      .then(({ data }) => data && setF((x) => (x.name ? x : { ...x, name: data.name })));
  }, [f.phone, store.id]);

  if (!jobs) return <><Back title="Orders" /><Loading /></>;
  const group = (k) => jobs.filter((j) => (k === 'open' ? j.status === 'Received' || j.status === 'In progress' : k === 'ready' ? j.status === 'Ready' : j.status === 'Delivered'));
  const shown = group(tab).sort((a, b) => (tab === 'done' ? new Date(b.done_at || 0) - new Date(a.done_at || 0) : a.due_on.localeCompare(b.due_on))).slice(0, tab === 'done' ? 50 : 500);

  async function create(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { toast('Enter the customer\'s 10-digit mobile'); return; }
    const total = Math.max(0, +f.total || 0), advance = Math.min(total, Math.max(0, +f.advance || 0));
    setBusy(true);
    try {
      let { data: cu } = await supabase.from('customers').select('id').eq('store_id', store.id).eq('phone', phone).maybeSingle();
      if (!cu) {
        const r = await supabase.from('customers').insert({ store_id: store.id, name: f.name.trim() || 'Customer ' + phone.slice(-4), phone, source: 'order' }).select('id').single();
        if (r.error) throw r.error; cu = r.data;
      }
      const { data: job, error } = await supabase.from('jobs').insert({
        store_id: store.id, customer_id: cu.id, title: f.title.trim(), details: f.details.trim(), due_on: f.due,
        total, advance, advance_via: f.via, created_by: user.id,
      }).select('id').single();
      if (error) throw error;
      toast('Order saved');
      nav(`/orders/${job.id}`);
    } catch (er) { toast(friendly(er)); }
    setBusy(false);
  }

  return (
    <>
      <Back title="Orders" />
      <div className="chips">
        {[['open', 'To do'], ['ready', 'Ready for pickup'], ['done', 'Delivered']].map(([k, l]) => (
          <button key={k} className="chip" style={tab === k ? { borderColor: 'var(--acc)', color: 'var(--acc)' } : null} onClick={() => setTab(k)}>{l} ({group(k).length})</button>
        ))}
      </div>
      <div className="list">
        {shown.map((j) => {
          const late = j.status !== 'Delivered' && j.status !== 'Ready' && j.due_on < localDate();
          return (
            <Link className="item" key={j.id} to={`/orders/${j.id}`}>
              <div className="grow">
                <div>#{j.job_no} · {j.title}</div>
                <div className={'small ' + (late ? 'err' : 'mut')}>{j.customer?.name || ''} · {j.status === 'Delivered' ? 'delivered' : 'due ' + dueText(j.due_on)}</div>
              </div>
              <span className={'tag ' + (j.status === 'Ready' ? 'ok' : '')}>{j.status}</span>
              <b>{inr(j.total - j.advance)}</b>
            </Link>
          );
        })}
        {!shown.length && <p className="empty">Nothing here.</p>}
      </div>
      <form className="card" onSubmit={create}>
        <h3>New order</h3>
        <div className="grid2">
          <label>Customer mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required autoComplete="off" /></label>
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>What's the order<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={HINT[store.type] || 'Order details'} required maxLength={120} /></label>
          <label>Ready by<input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} required /></label>
          <label>Total price (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={f.total} onChange={(e) => setF({ ...f, total: e.target.value })} required /></label>
          <label>Advance paid (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={f.advance} onChange={(e) => setF({ ...f, advance: e.target.value })} /></label>
          <label>Advance paid by<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}><option>Cash</option><option>UPI</option><option>Card</option></select></label>
          <label>Notes<input value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} placeholder={store.type === 'Bakery' ? 'Message on cake, flavour' : 'Optional'} /></label>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save order'}</button>
      </form>
    </>
  );
}

export function orderText(j, store, kind) {
  const bal = Math.max(0, j.total - j.advance);
  const n = firstName(j.customer?.name);
  if (kind === 'ready') return `Hi ${n}, your order #${j.job_no} (${j.title}) is ready for pickup at ${store.name}.${bal ? ` Balance to pay: ${inr(bal)}${store.upi_id ? ` (UPI: ${store.upi_id})` : ''}.` : ' It\'s fully paid.'} Thank you!`;
  return `Hi ${n}, ${store.name} has received your order #${j.job_no}: ${j.title}. It will be ready by ${dstr(j.due_on + 'T12:00:00')}. Total ${inr(j.total)}${+j.advance ? `, advance paid ${inr(j.advance)}, balance ${inr(bal)}` : ''}.`;
}

export function OrderView() {
  const { id } = useParams();
  const { store, user, can } = useSession();
  const nav = useNavigate();
  const [j, setJ] = useState(null);
  const [ask, setAsk] = useState(false);

  const load = () => supabase.from('jobs').select('*, customer:customers(id,name,phone,sms_only)').eq('id', id).maybeSingle().then(({ data }) => setJ(data || false));
  useEffect(() => { load(); }, [id]);
  if (j === null) return <><Back title="Order" /><Loading /></>;
  if (j === false) return <><Back title="Order" /><p className="mut">This order wasn't found.</p></>;

  async function stage(s) {
    const { error } = await supabase.from('jobs').update({ status: s }).eq('id', j.id);
    if (error) toast(friendly(error)); else load();
  }
  async function del() {
    const { error } = await supabase.from('jobs').delete().eq('id', j.id);
    setAsk(false);
    if (error) toast(friendly(error)); else { toast('Order deleted'); nav('/orders', { replace: true }); }
  }
  const send = (kind) => logSend({ storeId: store.id, customerId: j.customer?.id, kind: kind === 'ready' ? 'ready' : 'jobin', category: 'util', ref: j.id + ':' + kind, userId: user.id });
  const bal = Math.max(0, j.total - j.advance);
  const Row = ({ l, v, big }) => <div className="bx" style={{ fontSize: big ? 17 : 15, color: 'var(--ink)' }}><span>{l}</span>{big ? <b>{v}</b> : <span>{v}</span>}</div>;

  return (
    <>
      <Back title={`Order #${j.job_no}`} />
      <div className="card">
        <b style={{ fontSize: 18 }}>{j.title}</b>
        {j.details && <span className="mut">{j.details}</span>}
        <Row l="Customer" v={j.customer ? `${j.customer.name} · ${j.customer.phone}` : '—'} />
        <Row l="Ready by" v={`${dstr(j.due_on + 'T12:00:00')} (${dueText(j.due_on)})`} />
        <Row l="Total · advance" v={`${inr(j.total)} · ${inr(j.advance)} (${j.advance_via})`} />
        <Row l="Balance" v={inr(bal)} big />
      </div>
      <span className="small mut">Status</span>
      <div className="seg">
        {STAGES.map((s) => <button key={s} className={j.status === s ? 'on' : ''} disabled={!!j.bill_id} onClick={() => stage(s)}>{s}</button>)}
      </div>
      {j.customer?.phone && !j.customer.sms_only && (
        <div className="row">
          <a className="wa" href={waLink(j.customer.phone, orderText(j, store, 'in'))} target="_blank" rel="noopener" onClick={() => send('in')}><Icon.wa /> Send order receipt</a>
          {(j.status === 'Ready' || j.status === 'Delivered') && <a className="wa" href={waLink(j.customer.phone, orderText(j, store, 'ready'))} target="_blank" rel="noopener" onClick={() => send('ready')}><Icon.wa /> Tell them it's ready</a>}
        </div>
      )}
      {j.bill_id
        ? <Link className="btn ghost" to={`/bill/${j.bill_id}`}>View the bill</Link>
        : j.status === 'Ready' || j.status === 'Delivered'
          ? <Link className="btn" to={`/bill/new?job=${j.id}`}>Make the bill and hand over</Link>
          : <p className="small mut" style={{ margin: 0 }}>Mark it Ready when it's done, then message the customer.</p>}
      {can('editBill') && !j.bill_id && <button className="btn danger" onClick={() => setAsk(true)}>Delete order</button>}
      {ask && <Confirm text={`Delete order #${j.job_no}? This can't be undone.`} yes="Delete order" onYes={del} onNo={() => setAsk(false)} />}
    </>
  );
}
