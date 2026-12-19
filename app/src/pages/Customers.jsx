import { t as tr } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, tenDigits, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, ago, MONTHS } from '../lib/format.js';
import { Loading } from '../lib/ui.jsx';

export default function Customers() {
  const { store, can } = useSession();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ name: '', phone: '', bm: '', bd: '' });
  const [busy, setBusy] = useState(false);

  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  async function load(qq = q, append = false) {
    const { data, error } = await supabase.rpc('customer_page', { p_store: store.id, p_q: qq.trim(), p_limit: 100, p_offset: append ? rows.length : 0 });
    if (error) { toast(friendly(error)); setRows((r) => r || []); return; }
    const got = (data.rows || []).map((c) => ({ ...c, s: { visits: c.visits, spent: c.spent, last_visit: c.last_visit, credit_due: c.credit_due } }));
    setRows((r) => (append ? [...(r || []), ...got] : got)); setTotal(data.total); setMore(false);
  }
  // search in the database as the owner types (for shops with thousands of customers)
  useEffect(() => { const t = setTimeout(() => load(q), q ? 300 : 0); return () => clearTimeout(t); }, [q]);

  async function add(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { toast('Enter a 10-digit mobile number'); return; }
    setBusy(true);
    const { error } = await supabase.from('customers').insert({
      store_id: store.id, name: f.name.trim(), phone, source: 'manual',
      birth_month: f.bm ? +f.bm : null, birth_day: f.bd ? +f.bd : null,
    });
    setBusy(false);
    if (error) { toast(friendly(error)); return; }
    setF({ name: '', phone: '', bm: '', bd: '' });
    toast('Customer saved');
    load();
  }

  if (!rows) return <Loading />;
  const shown = rows;
  return (
    <>
      <div className="row" style={{ alignItems: 'center' }}>
        <h2 style={{ flex: 1 }}>{tr('Customers')} <span className="mut" style={{ fontWeight: 300, fontSize: 18 }}>{q ? `${total} found` : total}</span></h2>
        {can('settings') && <Link className="btn ghost" to="/customers/import">{tr('Import')}</Link>}
      </div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Search name or number')} aria-label="Search customers" />
      <div className="list">
        {shown.slice(0, 200).map((c) => (
          <Link className="item" key={c.id} to={`/customers/${c.id}`}>
            <div className="grow">
              <div>{c.name}</div>
              <div className="small mut">{c.phone} · {c.s.visits ? `${c.s.visits} visit${c.s.visits === 1 ? '' : 's'} · last ${ago(c.s.last_visit)}` : 'no bills yet'}</div>
            </div>
            {+c.s.credit_due > 0 && <span className="tag due">{inr(c.s.credit_due)} due</span>}
            <b>{inr(c.s.spent || 0)}</b>
          </Link>
        ))}
        {rows.length < total && <button className="btn ghost" disabled={more} onClick={() => { setMore(true); load(q, true); }}>{more ? 'Loading…' : `Show more (${total - rows.length} more)`}</button>}
        {!shown.length && <p className="empty">{rows.length ? 'No customers found.' : can('settings') ? <>No customers yet. Tap Import to bring in your old customers from Excel or your phone's contacts.</> : 'No customers yet.'}</p>}
      </div>
      <form className="card" onSubmit={add}>
        <h3>{tr('Add a customer')}</h3>
        <div className="grid2">
          <label>{tr('Name')}<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label>{tr('Mobile')}<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Birthday month<select value={f.bm} onChange={(e) => setF({ ...f, bm: e.target.value })}><option value="">—</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
          <label>Birthday day<input value={f.bd} onChange={(e) => setF({ ...f, bd: e.target.value })} type="number" min="1" max="31" inputMode="numeric" /></label>
        </div>
        <button className="btn ghost" disabled={busy}>{tr('Save customer')}</button>
      </form>
    </>
  );
}
