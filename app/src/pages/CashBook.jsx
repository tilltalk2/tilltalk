import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, tstr, dstr, localDate } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const CATS = ['Stock purchase', 'Salary', 'Rent', 'Electricity', 'Tea and snacks', 'Transport', 'Owner took cash', 'Other'];

export default function CashBook() {
  const { store, user, me, can } = useSession();
  const today = localDate();
  const [day, setDay] = useState(today);
  const [sum, setSum] = useState(null);
  const [cd, setCd] = useState(null);
  const [exps, setExps] = useState([]);
  const [open, setOpen] = useState('');
  const [counted, setCounted] = useState('');
  const [f, setF] = useState({ amount: '', category: 'Tea and snacks', note: '', via: 'Cash' });

  async function load() {
    const [{ data: s, error }, { data: d }, { data: e }] = await Promise.all([
      supabase.rpc('cash_summary', { p_store: store.id, p_day: day }),
      supabase.from('cash_days').select('*').eq('store_id', store.id).eq('day', day).maybeSingle(),
      supabase.from('expenses').select('*').eq('store_id', store.id).eq('spent_on', day).order('created_at'),
    ]);
    if (error) { toast(friendly(error)); return; }
    setSum(s?.[0] || null); setCd(d || null); setExps(e || []);
    setOpen(d && d.opening != null ? String(+d.opening) : '');
  }
  useEffect(() => { load(); }, [day, store.id]);

  if (!sum) return <><Back title="Cash book" /><Loading /></>;
  const closed = !!cd?.closed_at;
  const n = (k) => +sum[k] || 0;

  async function saveOpening() {
    const { error } = await supabase.rpc('set_opening_cash', { p_store: store.id, p_day: day, p_amount: +open || 0 });
    if (error) toast(friendly(error)); else { toast('Opening cash saved'); load(); }
  }
  async function close(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('close_day', { p_store: store.id, p_day: day, p_counted: +counted || 0 });
    if (error) toast(friendly(error)); else { toast('Day closed'); setCounted(''); load(); }
  }
  async function reopen() {
    const { error } = await supabase.rpc('reopen_day', { p_store: store.id, p_day: day });
    if (error) toast(friendly(error)); else load();
  }
  async function addExp(e) {
    e.preventDefault();
    const { error } = await supabase.from('expenses').insert({ store_id: store.id, spent_on: day, amount: +f.amount, category: f.category, note: f.note.trim(), paid_via: f.via, created_by: user.id, created_by_name: me?.name || '' });
    if (error) toast(friendly(error)); else { setF({ ...f, amount: '', note: '' }); toast('Expense added'); load(); }
  }
  async function delExp(x) {
    const { error } = await supabase.from('expenses').delete().eq('id', x.id);
    if (error) toast(friendly(error)); else load();
  }

  const Row = ({ l, v, sub }) => <div className="bx" style={{ fontSize: 15, color: 'var(--ink)' }}><span>{l}{sub && <span className="small mut"> · {sub}</span>}</span><b>{inr(v)}</b></div>;
  const diff = closed ? +cd.counted - +cd.expected : 0;
  const profit = n('total_sales') - n('returns_total') - n('cost_of_goods') - n('running_expenses');

  return (
    <>
      <Back title="Cash book" />
      {can('settings')
        ? <label>Day<input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value || today)} /></label>
        : <p className="mut" style={{ margin: 0 }}>Today, {dstr(day + 'T12:00:00')}</p>}

      <section className="card">
        <h3>Cash in the drawer</h3>
        <div className="row" style={{ alignItems: 'end' }}>
          <label>Opening cash (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={open} disabled={closed} onChange={(e) => setOpen(e.target.value)} placeholder="Cash in the drawer at opening" /></label>
          {!closed && <button className="btn ghost fixed" onClick={saveOpening}>Save</button>}
        </div>
        <Row l="+ Cash sales" v={n('cash_sales')} />
        <Row l="+ Credit paid back in cash" v={n('credit_cash')} />
        {n('advances_cash') > 0 && <Row l="+ Order advances in cash" v={n('advances_cash')} />}
        {n('wallet_cash') > 0 && <Row l="+ Wallet money and gift vouchers in cash" v={n('wallet_cash')} />}
        {n('refunds_cash') > 0 && <Row l="− Cash given back for returns" v={n('refunds_cash')} />}
        <Row l="− Expenses paid in cash" v={n('expenses_cash')} />
        <Row l="− Cash taken by owner" v={n('owner_took')} />
        <div className="bx" style={{ color: 'var(--ink)', borderTop: '1px solid var(--line)', paddingTop: 10, alignItems: 'center' }}>
          <span style={{ fontSize: 16 }}>Should be in the drawer</span><b className="big" style={{ fontSize: 26 }}>{inr(closed ? cd.expected : n('expected'))}</b>
        </div>
        {closed ? (
          <>
            <p className="note">Closed by {cd.closed_by_name} at {tstr(cd.closed_at)}. Counted {inr(cd.counted)}, {Math.abs(diff) < 1 ? 'which matches' : diff < 0 ? `short by ${inr(-diff)}` : `${inr(diff)} extra`}.</p>
            {can('settings') && <button className="btn ghost" onClick={reopen}>Reopen this day</button>}
          </>
        ) : (
          <form onSubmit={close} style={{ display: 'grid', gap: 10 }}>
            <label>Cash counted at closing (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} required /></label>
            <button className="btn">Close the day</button>
          </form>
        )}
      </section>

      <div className="kpis">
        <div className="kpi"><span className="small mut">Total sales</span><b>{inr(n('total_sales'))}</b></div>
        <div className="kpi"><span className="small mut">UPI</span><b>{inr(n('upi'))}</b></div>
        <div className="kpi"><span className="small mut">Card</span><b>{inr(n('card'))}</b></div>
        <div className="kpi"><span className="small mut">Given on credit</span><b>{inr(n('credit_given'))}</b></div>
        {n('returns_total') > 0 && <div className="kpi"><span className="small mut">Returns</span><b>{inr(n('returns_total'))}</b></div>}
        {n('wallet_used') > 0 && <div className="kpi"><span className="small mut">Paid from wallet or voucher</span><b>{inr(n('wallet_used'))}</b></div>}
      </div>

      {can('settings') && (
        <section className="card">
          <h3>Profit for the day</h3>
          <Row l="Sales" v={n('total_sales')} />
          {n('returns_total') > 0 && <Row l="− Returns" v={n('returns_total')} />}
          <Row l="− Cost of items sold" v={n('cost_of_goods')} />
          <Row l="− Running expenses" v={n('running_expenses')} />
          <div className="bx" style={{ color: 'var(--ink)', borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            <span style={{ fontSize: 16 }}>Profit</span><b style={{ fontSize: 24, color: profit < 0 ? 'var(--acc)' : 'var(--good)' }}>{inr(profit)}</b>
          </div>
          {n('items_without_cost') > 0 && <p className="small mut" style={{ margin: 0 }}>{n('items_without_cost')} item(s) sold had no cost price, so profit shows higher than it is. Add cost prices in Settings → Products.</p>}
          <p className="small mut" style={{ margin: 0 }}>Stock purchases and cash the owner took aren't subtracted here.</p>
        </section>
      )}

      <section className="card">
        <h3>Expenses</h3>
        <div className="list">
          {exps.map((x) => (
            <div className="item" key={x.id} style={{ cursor: 'default' }}>
              <div className="grow">{x.category}{x.note ? ' · ' + x.note : ''}<div className="small mut">{tstr(x.created_at)} · {x.paid_via} · {x.created_by_name}</div></div>
              <b>{inr(x.amount)}</b>
              {!closed && (can('settings') || x.created_by === user.id) && <button className="chip" onClick={() => delExp(x)} aria-label="Remove expense">Remove</button>}
            </div>
          ))}
          {!exps.length && <p className="empty">No expenses for this day.</p>}
        </div>
        {!closed && (
          <form onSubmit={addExp} style={{ display: 'grid', gap: 10 }}>
            <div className="grid2">
              <label>Amount (₹)<input type="number" min="1" step="0.01" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></label>
              <label>What for<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" /></label>
              <label>Paid by<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}><option>Cash</option><option>UPI</option></select></label>
            </div>
            <button className="btn ghost">Add expense</button>
          </form>
        )}
      </section>
    </>
  );
}
