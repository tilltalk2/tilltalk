import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, waLink, localDate } from '../lib/format.js';
import { Back, Confirm, Icon, Loading } from '../lib/ui.jsx';
import { logSend } from '../lib/data.js';

const expired = (q) => q.status === 'Open' && q.valid_until < localDate();
const tag = (q) => (expired(q) ? ['due', 'Expired'] : q.status === 'Billed' ? ['ok', 'Billed'] : q.status === 'Cancelled' ? ['', 'Cancelled'] : ['', 'Open']);

export function quoteText(q, store) {
  let t = `*${store.name}*\nQuote #${q.quote_no} · ${dstr(q.created_at)}\n${q.customer ? 'For: ' + q.customer.name + '\n' : ''}\n`;
  for (const i of q.items) t += `${i.name} x${+i.qty} = ${inr(i.price * i.qty)}\n`;
  if (+q.discount) t += `Discount: -${inr(q.discount)}\n`;
  t += `\n*Total: ${inr(q.total)}* (includes GST ${inr(q.gst_total)})\nValid until ${dstr(q.valid_until)}.\n`;
  if (store.phone) t += `Questions? Call ${store.phone}.\n`;
  return t;
}

export default function Quotes() {
  const { store } = useSession();
  const [list, setList] = useState(null);
  const [tab, setTab] = useState('open');
  useEffect(() => {
    supabase.from('quotes').select('*, customer:customers(name,phone)').eq('store_id', store.id).order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => setList(data || []));
  }, [store.id]);
  if (!list) return <><Back title="Quotes" /><Loading /></>;
  const shown = list.filter((q) => (tab === 'open' ? q.status === 'Open' : q.status !== 'Open'));
  const openVal = list.filter((q) => q.status === 'Open' && !expired(q)).reduce((a, q) => a + +q.total, 0);
  return (
    <>
      <Back title="Quotes" />
      <Link className="btn" to="/bill/new?quote=new">New quote</Link>
      {openVal > 0 && <p className="small mut" style={{ margin: 0 }}>{inr(openVal)} in open quotes. Follow up before they expire.</p>}
      <div className="seg">{[['open', 'Open'], ['done', 'Billed or cancelled']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      <div className="list">
        {shown.map((q) => { const [c, l] = tag(q); return (
          <Link className="item" key={q.id} to={`/quotes/${q.id}`}>
            <div className="grow">#{q.quote_no} · {q.customer?.name || '—'}<div className="small mut">{dstr(q.created_at)} · valid until {dstr(q.valid_until)}</div></div>
            <span className={'tag ' + c}>{l}</span>
            <b>{inr(q.total)}</b>
          </Link>
        ); })}
        {!shown.length && <p className="empty">{tab === 'open' ? 'No open quotes.' : 'Nothing here yet.'}</p>}
      </div>
    </>
  );
}

export function QuoteView() {
  const { id } = useParams();
  const { store, user } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState(null);
  const [ask, setAsk] = useState(false);
  const load = () => supabase.from('quotes').select('*, customer:customers(id,name,phone), bills(id,bill_no)').eq('id', id).maybeSingle().then(({ data }) => setQ(data ? { ...data, bill: data.bills?.[0] || null } : false));
  useEffect(() => { load(); }, [id]);
  async function cancel() {
    const { error } = await supabase.from('quotes').update({ status: 'Cancelled' }).eq('id', id);
    setAsk(false);
    if (error) toast(friendly(error)); else { toast('Quote cancelled'); load(); }
  }
  if (q === null) return <><Back title="Quote" /><Loading /></>;
  if (!q) return <><Back title="Quote" /><p className="empty">Not found.</p></>;
  const [c, l] = tag(q);
  return (
    <>
      <Back title={`Quote #${q.quote_no}`} />
      <div className="card rcpt">
        <div className="row" style={{ alignItems: 'center' }}><b style={{ flex: 1 }}>{q.customer?.name}</b><span className={'tag ' + c}>{l}</span></div>
        <div className="small mut">{dstr(q.created_at)} · valid until {dstr(q.valid_until)}</div>
        {q.items.map((i, k) => <div className="bx" key={k}><span>{i.name} × {+i.qty}</span><span>{inr(i.price * i.qty)}</span></div>)}
        {+q.discount > 0 && <div className="bx"><span>Discount</span><span>−{inr(q.discount)}</span></div>}
        <div className="bx"><b>Total</b><b>{inr(q.total)}</b></div>
        <div className="small mut">Includes GST {inr(q.gst_total)}</div>
      </div>
      {q.customer && q.status === 'Open' && (
        <a className="wa" href={waLink(q.customer.phone, quoteText(q, store))} target="_blank" rel="noopener"
          onClick={() => logSend({ storeId: store.id, customerId: q.customer.id, kind: 'quote', category: 'util', ref: q.id, userId: user.id })}><Icon.wa /> Send on WhatsApp</a>
      )}
      {q.status === 'Open' && <div className="row">
        <Link className="btn" to={`/bill/new?quote=${q.id}`}>{expired(q) ? 'Bill it anyway' : 'Customer is buying: make the bill'}</Link>
        <button className="btn ghost" onClick={() => setAsk(true)}>Cancel quote</button>
      </div>}
      {q.bill && <Link className="btn ghost" to={`/bill/${q.bill.id}`}>See bill #{q.bill.bill_no}</Link>}
      {ask && <Confirm text="Cancel this quote?" yes="Cancel quote" onYes={cancel} onNo={() => setAsk(false)} />}
    </>
  );
}
