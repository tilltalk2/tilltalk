import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, fill, waLink } from '../lib/format.js';
import { fetchAll, logSend, DAY, firstName } from '../lib/data.js';
import { Back, Loading, Icon } from '../lib/ui.jsx';
import { Upgrade } from './Reminders.jsx';

const AUD = {
  all: 'All customers',
  inactive: 'Not visited in 30+ days',
  regular: 'Regulars (3+ visits)',
  big: 'Spent ₹2,000 or more',
  bmonth: 'Birthday this month',
};
const PRESETS = {
  'Festive sale': 'Hi {name}! Festive sale at {store}: flat 15% off on everything till Sunday. Show code {code} at billing.',
  'New stock': 'Hi {name}, fresh new stock has arrived at {store}. Drop by this week with code {code} for a welcome gift.',
  'Weekend offer': 'Hi {name}, this weekend only at {store}: shop for ₹1,000 or more and get ₹100 off. Show code {code} at billing.',
};

// Ready festival messages (send 3 to 5 days before the festival)
const FESTIVALS = {
  'Diwali': 'Happy Diwali from {store}, {name}! 🪔 Light up the festival with 15% off on everything this week. Show code {code} at billing.',
  'Holi': 'Happy Holi, {name}! 🎨 Celebrate with colourful deals at {store}: 10% off till Sunday with code {code}.',
  'Eid': 'Eid Mubarak, {name}! 🌙 Special Eid offers at {store} this week. Show code {code} for 10% off.',
  'Christmas': 'Merry Christmas, {name}! 🎄 Gifts and treats at {store} with 10% off till 25 December. Code {code}.',
  'New Year': 'Happy New Year, {name}! 🎉 Start the year with ₹100 off on ₹1,000 at {store}. Code {code}, valid this week.',
  'Pongal / Sankranti': 'Happy Pongal and Sankranti, {name}! 🌾 Festive offers at {store} all week. Show code {code} at billing.',
  'Ugadi / Gudi Padwa': 'Happy new year, {name}! Ugadi and Gudi Padwa offers at {store}: 10% off with code {code}.',
  'Raksha Bandhan': 'Raksha Bandhan gifts at {store}, {name}! 🎁 10% off on gifts and sweets with code {code}.',
  'Ganesh Chaturthi': 'Ganpati Bappa Morya! 🙏 Festive offers at {store} for Ganesh Chaturthi. Show code {code}.',
  'Navratri / Durga Puja': 'Happy Navratri and Durga Puja, {name}! New festive collection at {store}, 10% off with code {code}.',
  'Onam': 'Happy Onam, {name}! 🌸 Onam specials at {store} this week. Code {code} at billing.',
  'Akshaya Tritiya': 'Akshaya Tritiya is the best day to buy gold, {name}. Special making charges at {store} this week. Show code {code}.',
  'Independence Day': 'Happy Independence Day, {name}! 🇮🇳 Freedom sale at {store}: 15% off till Sunday. Code {code}.',
  "Mother's Day": "Make Mum smile this Mother's Day, {name}! Gifts at {store} with 10% off. Code {code}.",
  'Back to school': 'School reopens soon, {name}! Get everything at {store} with 10% off this week. Code {code}.',
};

function inAudience(k, c, s) {
  if (c.opted_out || !c.phone || !c.consent_at) return false;   // offers only to customers who agreed
  const last = s?.last_visit ? new Date(s.last_visit).getTime() : 0;
  if (k === 'inactive') return !!last && Date.now() - last > 30 * DAY;
  if (k === 'regular') return (s?.visits || 0) >= 3;
  if (k === 'big') return +(s?.spent || 0) >= 2000;
  if (k === 'bmonth') return c.birth_month === new Date().getMonth() + 1;
  return true;
}

export default function Offers() {
  const { store, plan, user, can } = useSession();
  const nav = useNavigate();
  const [camps, setCamps] = useState(null);
  const [people, setPeople] = useState(null);
  const [f, setF] = useState({ name: '', aud: 'all', msg: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('campaigns').select('*, campaign_recipients(sent_at)').eq('store_id', store.id).order('created_at', { ascending: false })
      .then(({ data }) => setCamps(data || []));
    if (can('offers')) Promise.all([
      fetchAll(() => supabase.from('customers').select('id,phone,opted_out,birth_month,consent_at').eq('store_id', store.id).order('id')),
      fetchAll(() => supabase.from('customer_stats').select('customer_id,visits,spent,last_visit').eq('store_id', store.id).order('customer_id')),
    ]).then(([cs, st]) => { const m = Object.fromEntries(st.map((s) => [s.customer_id, s])); setPeople(cs.map((c) => ({ c, s: m[c.id] }))); });
  }, [store.id]);

  const counts = useMemo(() => people && Object.fromEntries(Object.keys(AUD).map((k) => [k, people.filter((p) => inAudience(k, p.c, p.s)).length])), [people]);

  if (plan && !plan.offers) return <><Back title="Offers" /><Upgrade what="Offer campaigns" /></>;
  if (!camps) return <><Back title="Offers" /><Loading /></>;

  async function create(e) {
    e.preventDefault();
    const to = people.filter((p) => inAudience(f.aud, p.c, p.s)).map((p) => p.c.id);
    if (!to.length) { toast('No customers in that group yet'); return; }
    setBusy(true);
    const base = (f.name.toUpperCase().replace(/[^A-Z]/g, '') || 'OFFER').slice(0, 6);
    const message = /\{code\}/.test(f.msg) ? f.msg.trim() : f.msg.trim() + ' Use code {code} at billing.';
    let camp = null, error = null;
    for (let i = 0; i < 5 && !camp; i++) {
      const code = base + (10 + Math.floor(Math.random() * 90));
      ({ data: camp, error } = await supabase.from('campaigns').insert({ store_id: store.id, name: f.name.trim(), audience: f.aud, code, message, created_by: user.id }).select().single());
      if (error && !/duplicate|unique/i.test(error.message)) break;
    }
    if (!camp) { setBusy(false); toast(friendly(error)); return; }
    for (let i = 0; i < to.length; i += 500) {
      const { error: e2 } = await supabase.from('campaign_recipients').insert(to.slice(i, i + 500).map((customer_id) => ({ campaign_id: camp.id, customer_id, store_id: store.id })));
      if (e2) { setBusy(false); toast(friendly(e2)); return; }
    }
    setBusy(false);
    nav(`/offers/${camp.id}`);
  }

  return (
    <>
      <Back title="Offers" />
      {can('offers') ? (
        <form className="card" onSubmit={create}>
          <h3>New offer</h3>
          <label>Offer name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Diwali sale" required maxLength={60} /></label>
          <label>Send to
            <select value={f.aud} onChange={(e) => setF({ ...f, aud: e.target.value })}>
              {Object.entries(AUD).map(([k, l]) => <option key={k} value={k}>{l}{counts ? ` (${counts[k]})` : ''}</option>)}
            </select>
          </label>
          {people && (() => { const n = people.filter((p) => !p.c.opted_out && !p.c.consent_at).length; return n > 0 && <p className="small mut" style={{ margin: 0 }}>Offers go only to customers who agreed to get them. {n} customer{n === 1 ? ' hasn\'t' : 's haven\'t'} agreed yet: tick “Agrees to offers on WhatsApp” on their next bill.</p>; })()}
          <div className="chips">{Object.keys(PRESETS).map((p) => <button type="button" key={p} className="chip" onClick={() => setF({ ...f, msg: PRESETS[p], name: f.name || p })}>{p}</button>)}</div>
          <details><summary className="small" style={{ cursor: 'pointer' }}>Festival offers</summary>
            <div className="chips" style={{ marginTop: 8 }}>{Object.keys(FESTIVALS).map((p) => <button type="button" key={p} className="chip" onClick={() => setF({ ...f, msg: FESTIVALS[p], name: p.split(' /')[0] + ' offer' })}>{p}</button>)}</div>
            <span className="small mut">Send 3 to 5 days before the festival, so customers plan their shopping with you.</span>
          </details>
          <label>Message<textarea value={f.msg} onChange={(e) => setF({ ...f, msg: e.target.value })} required maxLength={900} /></label>
          <span className="small mut">{'{name}'} and {'{store}'} fill in for each customer. Each offer gets its own code, such as DIWALI42, so you can see the sales it brings in. Customers who opted out are skipped.</span>
          <button className="btn" disabled={busy || !people}>{busy ? 'Creating…' : 'Create and start sending'}</button>
        </form>
      ) : <p className="mut" style={{ margin: 0 }}>Only the owner or a manager can create offers. You can send offers that already exist.</p>}
      <section>
        <h3>Offers</h3>
        <div className="list">
          {camps.map((k) => {
            const sent = k.campaign_recipients.filter((r) => r.sent_at).length;
            return (
              <Link className="item" key={k.id} to={`/offers/${k.id}`}>
                <div className="grow"><div>{k.name} <span className="small mut">· {k.code}</span></div><div className="small mut">{dstr(k.created_at)} · {AUD[k.audience]}</div></div>
                <span className={'tag ' + (sent >= k.campaign_recipients.length ? 'ok' : '')}>{sent}/{k.campaign_recipients.length} sent</span>
              </Link>
            );
          })}
          {!camps.length && <p className="empty">No offers yet.</p>}
        </div>
      </section>
    </>
  );
}

export function OfferView() {
  const { id } = useParams();
  const { store, user } = useSession();
  const [k, setK] = useState(null);
  const [rc, setRc] = useState([]);
  const [st, setSt] = useState(null);

  async function load() {
    const [{ data: camp }, list, coded] = await Promise.all([
      supabase.from('campaigns').select('*').eq('id', id).maybeSingle(),
      fetchAll(() => supabase.from('campaign_recipients').select('customer_id,sent_at,customer:customers(name,phone,sms_only)').eq('campaign_id', id).order('customer_id')),
      fetchAll(() => supabase.from('bills').select('total').eq('offer_id', id).is('cancelled_at', null).order('id')),
    ]);
    setK(camp || false); setRc(list);
    // Sales from messaged customers who came back within 14 days of the message.
    const sent = list.filter((r) => r.sent_at);
    let back = 0, backAmt = 0;
    if (sent.length) {
      const first = Math.min(...sent.map((r) => new Date(r.sent_at).getTime()));
      const bills = await fetchAll(() => supabase.from('bills').select('customer_id,total,created_at').eq('store_id', store.id).is('cancelled_at', null)
        .in('customer_id', sent.map((r) => r.customer_id).slice(0, 300)).gte('created_at', new Date(first).toISOString()).order('id'));
      const when = Object.fromEntries(sent.map((r) => [r.customer_id, new Date(r.sent_at).getTime()]));
      const who = new Set();
      for (const b of bills) { const t = new Date(b.created_at).getTime(), s = when[b.customer_id]; if (s && t > s && t <= s + 14 * DAY) { backAmt += +b.total; who.add(b.customer_id); } }
      back = who.size;
    }
    setSt({ coded: coded.length, codedAmt: coded.reduce((a, b) => a + +b.total, 0), back, backAmt, sent: sent.length });
  }
  useEffect(() => { load(); }, [id]);

  if (k === null) return <><Back title="Offer" /><Loading /></>;
  if (k === false) return <><Back title="Offer" /><p className="mut">This offer wasn't found.</p></>;

  async function mark(r, channel, text) {
    if (channel === 'sms') {
      try { await navigator.clipboard.writeText(text); toast(`Copied. Paste it into an SMS to ${r.customer.phone}`); } catch { toast('Couldn\'t copy here'); return; }
    }
    const now = new Date().toISOString();
    setRc((l) => l.map((x) => (x.customer_id === r.customer_id ? { ...x, sent_at: now } : x)));
    await supabase.from('campaign_recipients').update({ sent_at: now }).eq('campaign_id', k.id).eq('customer_id', r.customer_id);
    await logSend({ storeId: store.id, customerId: r.customer_id, kind: 'camp', category: 'mkt', ref: k.id + ':' + r.customer_id, userId: user.id, channel });
  }

  const cost = (st?.sent || 0) * 0.8631 * 1.18;
  return (
    <>
      <Back title={k.name} />
      {st && (
        <div className="kpis">
          <div className="kpi hot"><span className="small mut">Sales from customers who came back within 14 days</span><b>{inr(st.backAmt)}</b><span className="small mut">{st.back} of {st.sent} messaged</span></div>
          <div className="kpi"><span className="small mut">Bills with code {k.code}</span><b>{inr(st.codedAmt)}</b><span className="small mut">{st.coded} bill{st.coded === 1 ? '' : 's'}</span></div>
          <div className="kpi"><span className="small mut">WhatsApp cost if sent automatically</span><b>{inr(Math.round(cost))}</b><span className="small mut">{st.sent} messages</span></div>
          <div className="kpi"><span className="small mut">Sales per ₹1 of messages</span><b>{cost ? inr(Math.round(st.backAmt / cost)) : '—'}</b></div>
        </div>
      )}
      <div className="card"><p style={{ margin: 0 }}>{fill(k.message, { code: k.code, store: store.name })}</p><span className="small mut">Code: {k.code} · created {dstr(k.created_at)}</span></div>
      <section>
        <h3>Send to each customer ({rc.filter((r) => r.sent_at).length}/{rc.length} sent)</h3>
        <div className="list">
          {rc.map((r) => {
            const text = fill(k.message, { name: firstName(r.customer?.name), store: store.name, code: k.code });
            return (
              <div className="item" key={r.customer_id} style={{ cursor: 'default' }}>
                <div className="grow"><div>{r.customer?.name}</div><div className="small mut">{r.customer?.phone}</div></div>
                {r.sent_at ? <span className="tag ok">Sent</span>
                  : r.customer?.sms_only ? <button className="wa" onClick={() => mark(r, 'sms', text)}>Copy SMS</button>
                  : <a className="wa" href={waLink(r.customer?.phone, text)} target="_blank" rel="noopener" onClick={() => mark(r, 'manual', text)}><Icon.wa /> Send</a>}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
