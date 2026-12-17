import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, waLink, MONTHS } from '../lib/format.js';
import { Back, Confirm, Loading, Icon } from '../lib/ui.jsx';
import { BillRow } from './Home.jsx';
import { UpiQr, logManual } from './BillView.jsx';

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

  async function load() {
    const [{ data: cu }, { data: st }, { data: bills }] = await Promise.all([
      supabase.from('customers').select('*').eq('id', id).maybeSingle(),
      supabase.from('customer_stats').select('*').eq('customer_id', id).maybeSingle(),
      supabase.from('bills').select('id,bill_no,total,advance,payment_mode,paid_at,cancelled_at,created_at').eq('customer_id', id).order('created_at', { ascending: false }).limit(100),
    ]);
    if (!cu) { setC(false); return; }
    setC({ ...cu, s: st || {}, bills: (bills || []).map((b) => ({ ...b, customer: { name: cu.name } })) });
    setF({ name: cu.name, phone: cu.phone, bm: cu.birth_month || '', bd: cu.birth_day || '', opted_out: cu.opted_out, sms_only: cu.sms_only, gstin: cu.gstin || '' });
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
      {+c.s.credit_due > 0 && store.upi_id && <button className="btn" onClick={() => setQr(true)}>Collect {inr(c.s.credit_due)} by UPI QR</button>}
      {(+c.prev_visits > 0 || +c.prev_spend > 0) && <p className="small mut" style={{ margin: 0 }}>Includes history from before TillTalk: {inr(c.prev_spend)}{+c.prev_visits > 0 ? ` over ${c.prev_visits} visits` : ''}.</p>}

      <form className="card" onSubmit={save}>
        <p className="small mut" style={{ margin: 0 }}>{c.consent_at ? `Agreed to WhatsApp messages on ${dstr(c.consent_at)} (${c.consent_via}).` : 'Consent to messages not recorded yet.'}</p>
        <div className="grid2">
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label>Mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Birthday month<select value={f.bm} onChange={(e) => setF({ ...f, bm: e.target.value })}><option value="">—</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
          <label>Birthday day<input value={f.bd} onChange={(e) => setF({ ...f, bd: e.target.value })} type="number" min="1" max="31" inputMode="numeric" /></label>
          <label>GSTIN (businesses only)<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value })} maxLength={15} placeholder="Optional" autoComplete="off" /></label>
        </div>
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
