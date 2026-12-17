import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr } from '../lib/format.js';
import { Loading } from '../lib/ui.jsx';

export default function Admin() {
  const s = useSession();
  const [stores, setStores] = useState(null);
  const [plans, setPlans] = useState([]);
  const [usage, setUsage] = useState({});

  async function load() {
    const [{ data: st }, { data: pl }] = await Promise.all([
      supabase.from('stores').select('*').order('created_at', { ascending: false }),
      supabase.from('plans').select('*').order('sort'),
    ]);
    setStores(st || []); setPlans(pl || []);
    const us = {};
    await Promise.all((st || []).map(async (x) => { const { data } = await supabase.rpc('store_usage', { p_store: x.id }); us[x.id] = data?.[0]; }));
    setUsage(us);
  }
  useEffect(() => { load(); }, []);

  async function set(id, plan, status) {
    const { error } = await supabase.rpc('admin_set_plan', { p_store: id, p_plan: plan, p_status: status });
    if (error) toast(friendly(error)); else { toast('Saved'); load(); }
  }

  if (!stores) return <main><Loading /></main>;
  const reqs = stores.filter((x) => x.requested_plan_id);
  const due = stores.filter((x) => x.status === 'active').reduce((a, x) => a + Number(usage[x.id]?.amount_due || 0), 0);
  const body = (
    <>
      <div className="row" style={{ alignItems: 'center' }}>
        <h2 style={{ flex: '1 1 auto' }}>TillTalk admin</h2>
        {!s.store && <button className="btn ghost fixed" onClick={() => supabase.auth.signOut()}>Log out</button>}
      </div>
      <div className="kpis">
        <div className="kpi hot"><span className="small mut">This month from active stores</span><b>{inr(due)}</b></div>
        <div className="kpi"><span className="small mut">Stores</span><b>{stores.length}</b><span className="small mut">{stores.filter((x) => x.status === 'active').length} active</span></div>
      </div>
      {reqs.length > 0 && (
        <section className="card">
          <h3>Plan change requests</h3>
          {reqs.map((x) => (
            <div key={x.id} className="row" style={{ alignItems: 'center' }}>
              <div><b>{x.name}</b><div className="small mut">{plans.find((p) => p.id === x.plan_id)?.name} → {plans.find((p) => p.id === x.requested_plan_id)?.name}</div></div>
              <button className="btn fixed" onClick={() => set(x.id, x.requested_plan_id, null)}>Approve</button>
            </div>
          ))}
        </section>
      )}
      <section style={{ display: 'grid', gap: 8 }}>
        <h3>Stores</h3>
        <table className="stack">
          <thead><tr><th>Store</th><th>Plan</th><th>Status</th><th>Messages</th><th>Due</th></tr></thead>
          <tbody>
            {stores.map((x) => {
              const u = usage[x.id];
              return (
                <tr key={x.id}>
                  <td data-l="Store"><b>{x.name}</b><div className="small mut">{x.type} · {x.city} · {x.phone} · since {dstr(x.created_at)}</div></td>
                  <td data-l="Plan"><select value={x.plan_id} onChange={(e) => set(x.id, e.target.value, null)} aria-label="Plan">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                  <td data-l="Status"><select value={x.status} onChange={(e) => set(x.id, null, e.target.value)} aria-label="Status">{['trial', 'active', 'suspended'].map((t) => <option key={t}>{t}</option>)}</select></td>
                  <td data-l="Messages">{u ? `Offers ${u.mkt_used}/${u.mkt_included} · Bills ${u.util_used}/${u.util_included}` : '…'}</td>
                  <td data-l="Due">{u ? inr(u.amount_due) : '…'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!stores.length && <p className="empty">No stores yet.</p>}
      </section>
      <p className="note">Suspended stores can't log in. Plan prices and limits are in Supabase → Table Editor → plans.</p>
    </>
  );
  return s.store ? body : <main>{body}</main>;
}
