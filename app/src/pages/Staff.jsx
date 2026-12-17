import { useEffect, useState } from 'react';
import { supabase, loginEmail, tenDigits, friendly, staffFn } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { Confirm } from '../lib/ui.jsx';

const ROLE = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier / salesperson' };

// Owner-only: add salespeople and managers, change roles, block, reset, remove.
export default function Staff() {
  const { store, user } = useSession();
  const [list, setList] = useState([]);
  const [limit, setLimit] = useState(null);
  const [f, setF] = useState({ name: '', phone: '', role: 'cashier', pw: '' });
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const [shown, setShown] = useState(null); // temporary password to show once

  async function load() {
    const [{ data: m }, { data: u }] = await Promise.all([
      supabase.from('members').select('*').eq('store_id', store.id).order('created_at'),
      supabase.rpc('store_usage', { p_store: store.id }),
    ]);
    setList((m || []).filter((x) => x.role !== 'owner'));
    setLimit(u?.[0]?.max_staff ?? 0);
  }
  useEffect(() => { load(); }, [store.id]);

  async function add(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { toast('Enter a 10-digit mobile number'); return; }
    setBusy(true);
    try {
      await staffFn({ action: 'add', store_id: store.id, name: f.name.trim(), phone, role: f.role, password: f.pw, email: loginEmail(phone) });
      toast(`${f.name.trim()} can now log in with ${phone}`);
      setF({ name: '', phone: '', role: 'cashier', pw: '' });
      load();
    } catch (er) { toast(er.message); }
    setBusy(false);
  }
  async function update(m, patch, msg) {
    const { error } = await supabase.from('members').update(patch).eq('store_id', store.id).eq('user_id', m.user_id);
    if (error) toast(friendly(error)); else { toast(msg); load(); }
  }
  async function reset(m) {
    try { const r = await staffFn({ action: 'reset', store_id: store.id, user_id: m.user_id }); setShown({ name: m.name, phone: m.phone, pw: r.password }); }
    catch (er) { toast(er.message); }
  }
  async function remove(m) {
    setBusy(true);
    try { await staffFn({ action: 'remove', store_id: store.id, user_id: m.user_id }); toast(`${m.name}'s login removed`); load(); }
    catch (er) { toast(er.message); }
    setBusy(false); setAsk(null);
  }

  const full = limit !== null && list.length >= limit;
  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h3 style={{ flex: '1 1 auto' }}>Staff logins</h3>
        {limit !== null && <span className="tag fixed">{list.length} / {limit}</span>}
      </div>
      <p className="small mut" style={{ margin: 0 }}>
        Each salesperson logs in on their own phone with their own mobile number. <b>Cashiers / salespeople</b> make bills, add customers and send messages. <b>Managers</b> can also edit or cancel bills, delete customers, change prices and store settings. Only you manage staff and the plan, and you're alerted when staff cancel or edit bills or give big discounts.
      </p>
      <div className="list">
        {list.map((m) => (
          <div key={m.user_id} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)', display: 'grid', gap: 8 }}>
            <div className="row" style={{ alignItems: 'center' }}>
              <div style={{ flex: '1 1 auto' }}>
                <b>{m.name}</b>{!m.active && <span className="tag due" style={{ marginLeft: 8 }}>Blocked</span>}
                <div className="small mut">{m.phone} · {ROLE[m.role]}</div>
              </div>
            </div>
            <div className="chips">
              <button className="chip" onClick={() => update(m, { role: m.role === 'cashier' ? 'manager' : 'cashier' }, `${m.name} is now a ${m.role === 'cashier' ? 'manager' : 'cashier'}`)}>Make {m.role === 'cashier' ? 'manager' : 'cashier'}</button>
              <button className="chip" onClick={() => update(m, { active: !m.active }, m.active ? `${m.name} is blocked` : `${m.name} can log in again`)}>{m.active ? 'Block' : 'Unblock'}</button>
              <button className="chip" onClick={() => reset(m)}>Reset password</button>
              <button className="chip" onClick={() => setAsk(m)}>Remove</button>
            </div>
            <Commission m={m} onSave={(pct) => update(m, { commission_pct: pct }, `${m.name}'s commission is now ${pct}%`)} />
          </div>
        ))}
        {!list.length && <p className="empty">No staff logins yet.</p>}
      </div>
      {full ? (
        <p className="small mut" style={{ margin: 0 }}>{limit ? 'All staff logins on your plan are in use.' : 'Your plan doesn\'t include staff logins.'} Upgrade your plan above for more.</p>
      ) : (
        <form onSubmit={add} style={{ display: 'grid', gap: 10 }}>
          <div className="grid2">
            <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={60} /></label>
            <label>Their mobile (their login)<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
            <label>Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="cashier">Cashier / salesperson</option><option value="manager">Manager</option></select></label>
            <label>Starting password<input value={f.pw} onChange={(e) => setF({ ...f, pw: e.target.value })} minLength={6} required autoComplete="new-password" /></label>
          </div>
          <button className="btn ghost" disabled={busy}>{busy ? 'Adding…' : 'Add staff login'}</button>
          <span className="small mut">Give them the mobile number and password. They can change the password in Settings after logging in.</span>
        </form>
      )}
      {shown && (
        <div className="modal" role="dialog" aria-modal="true">
          <div className="card">
            <p style={{ margin: 0 }}>New password for <b>{shown.name}</b> (login {shown.phone}). Give it to them and ask them to change it in Settings. It won't be shown again.</p>
            <p className="big" style={{ margin: 0, letterSpacing: '.06em' }}>{shown.pw}</p>
            <button className="btn" onClick={() => setShown(null)}>Done</button>
          </div>
        </div>
      )}
      {ask && <Confirm text={`Remove ${ask.name}'s login? They won't be able to log in any more. Bills they made stay in your records.`} yes="Remove login" busy={busy} onYes={() => remove(ask)} onNo={() => setAsk(null)} />}
    </section>
  );
}

function Commission({ m, onSave }) {
  const [v, setV] = useState(String(+m.commission_pct || 0));
  const changed = +v !== +m.commission_pct;
  return (
    <form className="row" style={{ alignItems: 'center', gap: 8 }} onSubmit={(e) => { e.preventDefault(); onSave(Math.max(0, Math.min(50, +v || 0))); }}>
      <label className="small mut" style={{ flex: 1 }} htmlFor={'cm' + m.user_id}>Commission, % of their sales before GST</label>
      <input id={'cm' + m.user_id} value={v} onChange={(e) => setV(e.target.value)} type="number" min="0" max="50" step="0.1" inputMode="decimal" style={{ width: 80 }} />
      {changed && <button className="btn ghost fixed">Save</button>}
    </form>
  );
}
