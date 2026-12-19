import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, localDate, MONTHS } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

export default function Salary() { return <><Back title="Staff salary" /><Locked id="salary"><SalaryBook /></Locked></>; }

const KIND = { advance: 'Advance', deduction: 'Deduction', bonus: 'Bonus', paid: 'Salary paid' };

// Owner: monthly salary from days present, minus advances and deductions.
function SalaryBook() {
  const { store, user, me } = useSession();
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const first = month + '-01';
  const last = localDate(new Date(+month.slice(0, 4), +month.slice(5, 7), 0));
  async function load() {
    const [{ data: staff }, { data: pay }, { data: att }, { data: moves }] = await Promise.all([
      supabase.from('members').select('user_id,name,role,active').eq('store_id', store.id).neq('role', 'owner').order('name'),
      supabase.from('staff_pay').select('*').eq('store_id', store.id),
      supabase.from('attendance').select('user_id,day').eq('store_id', store.id).gte('day', first).lte('day', last),
      supabase.from('salary_moves').select('*').eq('store_id', store.id).eq('month', first).order('created_at'),
    ]);
    setD({ staff: staff || [], pay: pay || [], att: att || [], moves: moves || [] });
  }
  useEffect(() => { load(); }, [store.id, month]);
  if (!d) return <Loading />;

  async function setPay(m, monthly, days) {
    const { error } = await supabase.from('staff_pay').upsert({ store_id: store.id, user_id: m.user_id, monthly: +monthly || 0, days: Math.min(31, Math.max(1, +days || 26)) });
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }
  async function add(e) {
    e.preventDefault();
    const { error } = await supabase.from('salary_moves').insert({ store_id: store.id, user_id: f.m.user_id, month: first, kind: f.kind, amount: +f.amount, via: ['advance', 'paid'].includes(f.kind) ? f.via : null, note: f.note.trim(), by_name: me?.name || '' });
    if (error) { toast(friendly(error)); return; }
    // money that left the shop goes in the cash book
    if (['advance', 'paid'].includes(f.kind)) {
      await supabase.from('expenses').insert({ store_id: store.id, spent_on: localDate(), amount: +f.amount, category: 'Salary', note: `${KIND[f.kind]}: ${f.m.name}${f.note ? ' · ' + f.note.trim() : ''}`.slice(0, 120), paid_via: f.via, created_by: user.id, created_by_name: me?.name || '' });
    }
    toast('Saved'); setF(null); load();
  }
  async function del(x) { await supabase.from('salary_moves').delete().eq('id', x.id); load(); }

  return (
    <>
      <label>Month<input type="month" value={month} max={localDate().slice(0, 7)} onChange={(e) => setMonth(e.target.value || localDate().slice(0, 7))} /></label>
      {d.staff.map((m) => {
        const p = d.pay.find((x) => x.user_id === m.user_id) || { monthly: 0, days: 26 };
        const present = new Set(d.att.filter((a) => a.user_id === m.user_id).map((a) => a.day)).size;
        const mv = d.moves.filter((x) => x.user_id === m.user_id);
        const sum = (k) => mv.filter((x) => x.kind === k).reduce((a, x) => a + +x.amount, 0);
        const earned = Math.round((+p.monthly / +p.days) * Math.min(present, +p.days));
        const net = earned + sum('bonus') - sum('advance') - sum('deduction') - sum('paid');
        return (
          <div className="card" key={m.user_id}>
            <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{m.name}</b><span className="small mut">{m.role}{m.active ? '' : ' · switched off'}</span></div>
            <form className="row3" onSubmit={(e) => { e.preventDefault(); setPay(m, e.target.monthly.value, e.target.days.value); }}>
              <label>Salary a month (₹)<input name="monthly" defaultValue={+p.monthly || ''} type="number" min="0" inputMode="decimal" /></label>
              <label>Working days<input name="days" defaultValue={p.days} type="number" min="1" max="31" inputMode="numeric" /></label>
              <button className="btn ghost">Save</button>
            </form>
            <div className="bx" style={{ color: 'var(--ink)' }}><span>Days present in {MONTHS[+month.slice(5) - 1]}</span><b>{present}</b></div>
            <div className="bx" style={{ color: 'var(--ink)' }}><span>Earned</span><b>{inr(earned)}</b></div>
            {mv.map((x) => <div className="bx" key={x.id} style={{ color: 'var(--ink)' }}><span>{KIND[x.kind]}{x.note ? ` · ${x.note}` : ''} <span className="small mut">{dstr(x.created_at)}</span> <button className="chip" onClick={() => del(x)} aria-label="Remove">✕</button></span><b>{x.kind === 'bonus' ? '+' : '−'}{inr(x.amount)}</b></div>)}
            <div className="bx" style={{ color: 'var(--ink)', borderTop: '1px solid var(--line)', paddingTop: 8 }}><span style={{ fontSize: 16 }}>Still to pay</span><b style={{ fontSize: 20 }}>{inr(net)}</b></div>
            <div className="chips">
              {['advance', 'deduction', 'bonus'].map((k) => <button key={k} className="chip" onClick={() => setF({ m, kind: k, amount: '', via: 'Cash', note: '' })}>+ {KIND[k]}</button>)}
              {net > 0 && <button className="chip" onClick={() => setF({ m, kind: 'paid', amount: String(net), via: 'Cash', note: '' })}>Pay {inr(net)}</button>}
            </div>
            {f?.m.user_id === m.user_id && <form onSubmit={add} style={{ display: 'grid', gap: 8 }}>
              <div className="grid2">
                <label>{KIND[f.kind]} (₹)<input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} type="number" min="1" inputMode="decimal" required /></label>
                {['advance', 'paid'].includes(f.kind) && <label>Paid by<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}><option>Cash</option><option>UPI</option></select></label>}
                <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" /></label>
              </div>
              <div className="row"><button className="btn ghost">Save</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button></div>
            </form>}
          </div>
        );
      })}
      {!d.staff.length && <p className="empty">No staff yet. Add staff in Settings.</p>}
      <p className="small mut" style={{ margin: 0 }}>Days present come from staff tapping “Start my day” on their phone. Advances and salary paid also go in the cash book as a Salary expense. Only you can see this page.</p>
    </>
  );
}
