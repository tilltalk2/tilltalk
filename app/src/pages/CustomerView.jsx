import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, waLink, MONTHS } from '../lib/format.js';
import { Back, Confirm, Loading, Icon } from '../lib/ui.jsx';
import { BillRow } from './Home.jsx';
import { UpiQr, logManual } from './BillView.jsx';
import { Measurements, Prescriptions } from './Packs.jsx';
import { Link } from 'react-router-dom';
import { tstr, localDate } from '../lib/format.js';
import { useAddons } from '../lib/addons.jsx';

export default function CustomerView() {
  const { id } = useParams();
  const { store, can, user } = useSession();
  const nav = useNavigate();
  const [c, setC] = useState(null);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const [qr, setQr] = useState(false);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const addons = useAddons();

  async function load() {
    const [{ data: cu }, { data: st }, { data: bills }] = await Promise.all([
      supabase.from('customers').select('*').eq('id', id).maybeSingle(),
      supabase.from('customer_stats').select('*').eq('customer_id', id).maybeSingle(),
      supabase.from('bills').select('id,bill_no,total,advance,payment_mode,paid_at,cancelled_at,created_at').eq('customer_id', id).order('created_at', { ascending: false }).limit(100),
    ]);
    if (!cu) { setC(false); return; }
    setC({ ...cu, s: st || {}, bills: (bills || []).map((b) => ({ ...b, customer: { name: cu.name } })) });
    setF({ name: cu.name, phone: cu.phone, bm: cu.birth_month || '', bd: cu.birth_day || '', opted_out: cu.opted_out, sms_only: cu.sms_only, gstin: cu.gstin || '', address: cu.address || '', ws: cu.price_list === 'wholesale' });
    setMsg(`Hi ${cu.name.split(' ')[0]}, `);
  }
  useEffect(() => { load(); }, [id]);

  if (c === null) return <Loading />;
  if (c === false) return <><Back title="Customer" /><p className="mut">This customer wasn't found.</p></>;

  async function save(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length < 10) { toast('Enter a 10-digit mobile number'); return; }
    const gstin = f.gstin.trim().toUpperCase();
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) { toast('A GSTIN has 15 letters and digits.'); return; }
    const { error } = await supabase.from('customers').update({
      name: f.name.trim(), phone, gstin, birth_month: f.bm ? +f.bm : null, birth_day: f.bd ? +f.bd : null, opted_out: f.opted_out, sms_only: f.sms_only,
      address: f.address.trim().slice(0, 300), ...(can('settings') ? { price_list: f.ws ? 'wholesale' : 'retail' } : {}),
    }).eq('id', c.id);
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  async function del() {
    setBusy(true);
    const { error } = await supabase.rpc('delete_customer', { p_customer: c.id });
    setBusy(false); setAsk(false);
    if (error) toast(friendly(error)); else { toast('Customer deleted'); nav('/customers', { replace: true }); }
  }

  return (
    <>
      <Back title={c.name} />
      <div className="kpis">
        <div className="kpi"><span className="small mut">Spent</span><b>{inr(c.s.spent || 0)}</b></div>
        <div className="kpi"><span className="small mut">Visits</span><b>{c.s.visits || 0}</b></div>
        {+c.s.credit_due > 0 && <div className="kpi hot"><span className="small mut">Credit pending</span><b>{inr(c.s.credit_due)}</b></div>}
      </div>
      {(store.packs || []).includes('measure') && <Measurements c={c} onSaved={load} />}
      {(store.packs || []).includes('eyes') && <Prescriptions c={c} />}
      {(store.settings?.loyalty?.on || store.settings?.referral?.on || c.points > 0) && <Points c={c} onChange={load} />}
      {+c.s.credit_due > 0 && store.upi_id && <button className="btn" onClick={() => setQr(true)}>Collect {inr(c.s.credit_due)} by UPI QR</button>}
      <Wallet c={c} onChange={load} />
      <CustPackages c={c} />
      <div className="row">
        <Link className="btn ghost" to={`/print/khata/${c.id}`}>Account statement (khata)</Link>
        <a className="btn ghost" target="_blank" rel="noopener" href={waLink(c.phone, `Hi ${c.name.split(' ')[0]}, see your bills, points and dues at ${store.name} any time here: ${location.origin}/me?c=${c.id}&k=${c.access_token}`)}>Send their account link</a>
        {can('settings') && <CreditLimit c={c} onSaved={load} />}
      </div>
      {(+c.prev_visits > 0 || +c.prev_spend > 0) && <p className="small mut" style={{ margin: 0 }}>Includes history from before TillTalk: {inr(c.prev_spend)}{+c.prev_visits > 0 ? ` over ${c.prev_visits} visits` : ''}.</p>}

      <form className="card" onSubmit={save}>
        <div className="row" style={{ alignItems: 'center' }}>
          <p className="small mut" style={{ margin: 0, flex: 1 }}>{c.consent_at ? `Agreed to offers on WhatsApp on ${dstr(c.consent_at)}${c.consent_via ? ` (${c.consent_via})` : ''}.` : 'Hasn’t agreed to get offers yet. Bills and reminders about their own purchases still go.'}</p>
          <button type="button" className="chip fixed" onClick={async () => {
            const { error } = await supabase.from('customers').update(c.consent_at ? { consent_at: null, consent_via: null } : { consent_at: new Date().toISOString(), consent_via: 'counter' }).eq('id', c.id);
            if (error) toast(friendly(error)); else load();
          }}>{c.consent_at ? 'Stop offers' : 'Agrees to offers'}</button>
        </div>
        <div className="grid2">
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label>Mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Birthday month<select value={f.bm} onChange={(e) => setF({ ...f, bm: e.target.value })}><option value="">—</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
          <label>Birthday day<input value={f.bd} onChange={(e) => setF({ ...f, bd: e.target.value })} type="number" min="1" max="31" inputMode="numeric" /></label>
          <label>GSTIN (businesses only)<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value })} maxLength={15} placeholder="Optional" autoComplete="off" /></label>
          <label>Address<input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} placeholder="For delivery and invoices" /></label>
        </div>
        {can('settings') && addons.has('wholesale') && <label className="sw"><input type="checkbox" checked={f.ws} onChange={(e) => setF({ ...f, ws: e.target.checked })} /> Wholesale customer (gets wholesale prices)</label>}
        <label className="sw"><input type="checkbox" checked={f.opted_out} onChange={(e) => setF({ ...f, opted_out: e.target.checked })} /> Opted out of offers and reminders</label>
        <label className="sw"><input type="checkbox" checked={f.sms_only} onChange={(e) => setF({ ...f, sms_only: e.target.checked })} /> Not on WhatsApp: send messages by SMS</label>
        <button className="btn ghost">Save changes</button>
      </form>

      <div className="card">
        <h3>Message on WhatsApp</h3>
        <textarea value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="Message" />
        <a className="wa" href={waLink(c.phone, msg)} target="_blank" rel="noopener" onClick={() => logManual(store.id, c.id, 'manual', 'mkt', null, user.id)}><Icon.wa /> Open in WhatsApp</a>
      </div>

      <section>
        <h3>Bills</h3>
        <div className="list">
          {c.bills.map((b) => <BillRow key={b.id} b={b} />)}
          {!c.bills.length && <p className="empty">No bills yet.</p>}
        </div>
      </section>

      {can('deleteCust') && (
        <div className="card">
          <h3>Delete this customer</h3>
          <p className="small mut" style={{ margin: 0 }}>Use this when a customer asks you to remove their data. Their details and message history are deleted. Past bills stay for your GST records, without their name or number.</p>
          <button className="btn danger" onClick={() => setAsk(true)}>Delete customer</button>
        </div>
      )}
      {qr && <UpiQr store={store} amount={c.s.credit_due} note={`Dues ${c.name}`} onClose={() => setQr(false)} />}
      {ask && <Confirm text={`Delete ${c.name}? This can't be undone.`} yes="Delete customer" busy={busy} onYes={del} onNo={() => setAsk(false)} />}
    </>
  );
}

function Points({ c, onChange }) {
  const { store, can, user } = useSession();
  const [hist, setHist] = useState(null);
  const [adj, setAdj] = useState({ n: '', note: '' });
  const R = store.settings?.referral || {};
  useEffect(() => { setHist(null); }, [c.points]);
  async function showHist() {
    const { data } = await supabase.from('loyalty_moves').select('*').eq('customer_id', c.id).order('created_at', { ascending: false }).limit(50);
    setHist(data || []);
  }
  async function adjust(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('adjust_points', { p_customer: c.id, p_points: Math.round(+adj.n), p_note: adj.note.trim() });
    if (error) toast(friendly(error)); else { toast('Points updated'); setAdj({ n: '', note: '' }); onChange(); }
  }
  const val = +store.settings?.loyalty?.point_value || 0;
  const share = `Hi! I shop at ${store.name}. Use my code *${c.ref_code}* on your first bill${+R.new_discount ? ` and get ${inr(R.new_discount)} off` : ''}.`;
  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <div style={{ flex: 1 }}><div className="small mut">Loyalty points</div><div className="big">{c.points}</div></div>
        {val > 0 && <span className="small mut">worth {inr(c.points * val)}</span>}
      </div>
      {R.on && <p className="small" style={{ margin: 0 }}>Referral code <b>{c.ref_code}</b>{c.referred_by ? ' · joined through a referral' : ''}</p>}
      <div className="chips">
        {R.on && !c.sms_only && <a className="chip" href={waLink(c.phone, `Your referral code at ${store.name} is *${c.ref_code}*. Forward this to friends:\n\n${share}`)} target="_blank" rel="noopener"
          onClick={() => logManual(store.id, c.id, 'manual', 'util', null, user.id)}>Send them their code</a>}
        <button className="chip" onClick={showHist}>Points history</button>
      </div>
      {hist && <div className="list">
        {hist.map((h) => <div className="item" key={h.id} style={{ cursor: 'default' }}><div className="grow">{h.note || h.kind}<div className="small mut">{dstr(h.created_at)}{h.by_name ? ' · ' + h.by_name : ''}</div></div><b style={{ color: h.points < 0 ? 'var(--acc)' : 'var(--good)' }}>{h.points > 0 ? '+' : ''}{h.points}</b></div>)}
        {!hist.length && <p className="empty">No points yet.</p>}
      </div>}
      {can('settings') && <form style={{ display: 'grid', gridTemplateColumns: '96px minmax(0,1fr) auto', gap: 8 }} onSubmit={adjust}>
        <input value={adj.n} onChange={(e) => setAdj({ ...adj, n: e.target.value })} type="number" step="1" inputMode="numeric" placeholder="+50" aria-label="Points to add or take away" required />
        <input value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} placeholder="Reason" aria-label="Reason" maxLength={120} />
        <button className="btn ghost fixed">Change</button>
      </form>}
    </div>
  );
}

// Money the customer keeps with the shop: advances, change kept, returns as store credit.
function Wallet({ c, onChange }) {
  const { store, can } = useSession();
  const [f, setF] = useState(null);
  const [hist, setHist] = useState(null);
  async function go(e) {
    e.preventDefault();
    const { error } = f.kind === 'add'
      ? await supabase.rpc('wallet_add', { p_store: store.id, p_customer: c.id, p_amount: +f.amount, p_via: f.via, p_note: f.note.trim() })
      : await supabase.rpc('wallet_refund', { p_store: store.id, p_customer: c.id, p_amount: +f.amount, p_via: f.via === 'Card' ? 'Cash' : f.via });
    if (error) { toast(friendly(error)); return; }
    toast(f.kind === 'add' ? 'Added to wallet' : 'Given back'); setF(null); setHist(null); onChange();
  }
  const show = () => supabase.from('wallet_moves').select('*').eq('customer_id', c.id).order('created_at', { ascending: false }).limit(50).then(({ data }) => setHist(data || []));
  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <div style={{ flex: 1 }}><div className="small mut">Wallet (advance) balance</div><div className="big">{inr(c.wallet)}</div></div>
        <button className="chip" onClick={() => setF({ kind: 'add', amount: '', via: 'Cash', note: '' })}>Add money</button>
        {can('settings') && +c.wallet > 0 && <button className="chip" onClick={() => setF({ kind: 'out', amount: String(+c.wallet), via: 'Cash', note: '' })}>Give back</button>}
        <button className="chip" onClick={show}>History</button>
      </div>
      {f && <form onSubmit={go} style={{ display: 'grid', gap: 8 }}>
        <div className="grid2">
          <label>{f.kind === 'add' ? 'Amount received (₹)' : 'Amount to give back (₹)'}<input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} type="number" min="1" step="0.01" inputMode="decimal" required /></label>
          <label>{f.kind === 'add' ? 'Paid by' : 'Given by'}<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}><option>Cash</option><option>UPI</option>{f.kind === 'add' && <option>Card</option>}</select></label>
          {f.kind === 'add' && <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. advance for wedding order" /></label>}
        </div>
        <div className="row"><button className="btn ghost">{f.kind === 'add' ? 'Add to wallet' : 'Give back'}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button></div>
      </form>}
      {hist && <div className="list">
        {hist.map((h) => <div className="item" key={h.id} style={{ cursor: 'default' }}><div className="grow">{h.note || h.kind}{h.via ? ` · ${h.via}` : ''}<div className="small mut">{dstr(h.created_at)}, {tstr(h.created_at)}{h.by_name ? ' · ' + h.by_name : ''}</div></div><b style={{ color: h.amount < 0 ? 'var(--acc)' : 'var(--good)' }}>{h.amount > 0 ? '+' : ''}{inr(h.amount)}</b></div>)}
        {!hist.length && <p className="empty">Nothing yet.</p>}
      </div>}
      <span className="small mut">Use the wallet on the bill screen with “Pay from wallet”.</span>
    </div>
  );
}

function CustPackages({ c }) {
  const [list, setList] = useState(null);
  const load = () => supabase.from('customer_packages').select('*').eq('customer_id', c.id).order('created_at', { ascending: false }).then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [c.id]);
  async function use(p) {
    const { data, error } = await supabase.rpc('use_package_visit', { p_cp: p.id });
    if (error) toast(friendly(error)); else { toast(`Visit counted. ${data} left.`); load(); }
  }
  if (!list?.length) return null;
  const today = localDate();
  return (
    <div className="card">
      <h3>Packages and memberships</h3>
      {list.map((p) => {
        const ended = (p.ends_on && p.ends_on < today) || (p.visits_total != null && p.visits_left <= 0 && !p.discount_pct);
        return (
          <div className="bx" key={p.id} style={{ color: 'var(--ink)', alignItems: 'center', gap: 8, opacity: ended ? 0.6 : 1 }}>
            <span style={{ flex: 1 }}>{p.name}<br /><span className="small mut">{[p.visits_total != null && `${p.visits_left} of ${p.visits_total} visits left`, p.discount_pct && `${+p.discount_pct}% off`, p.ends_on && `${ended ? 'ended' : 'till'} ${dstr(p.ends_on)}`].filter(Boolean).join(' · ')}</span></span>
            {!ended && p.visits_left > 0 && <button className="chip" onClick={() => use(p)}>Use a visit</button>}
          </div>
        );
      })}
    </div>
  );
}

function CreditLimit({ c, onSaved }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(c.credit_limit ?? '');
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.from('customers').update({ credit_limit: v === '' ? null : +v }).eq('id', c.id);
    if (error) toast(friendly(error)); else { toast('Saved'); setOpen(false); onSaved(); }
  }
  if (!open) return <button className="btn ghost" onClick={() => setOpen(true)}>Credit limit{c.credit_limit != null ? `: ${inr(c.credit_limit)}` : ''}</button>;
  return (
    <form className="row" onSubmit={save} style={{ gap: 8 }}>
      <input value={v} onChange={(e) => setV(e.target.value)} type="number" min="0" inputMode="decimal" placeholder="Shop's usual limit" aria-label="Credit limit for this customer" style={{ width: 170 }} />
      <button className="btn ghost fixed">Save</button>
    </form>
  );
}
