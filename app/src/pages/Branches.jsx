import { useEffect, useState } from 'react';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, startOfDay, STORE_TYPES } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const STATUS = { pending: 'Waiting for approval', trial: 'Trial', active: 'Active', suspended: 'On hold' };

// Owner: all branches side by side, and opening a new branch.
export default function Branches() {
  const s = useSession();
  const [all, setAll] = useState(null);
  const [nums, setNums] = useState({});
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    const { data } = await supabase.rpc('my_stores');
    setAll(data || []);
    const t0 = startOfDay().toISOString();
    const now = new Date(); const m0 = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const out = {};
    await Promise.all((s.stores || []).map(async (st) => {
      const [{ data: b }, { data: cr }] = await Promise.all([
        supabase.from('bills').select('total,created_at').eq('store_id', st.id).is('cancelled_at', null).gte('created_at', m0).limit(20000),
        supabase.from('bills').select('total,advance').eq('store_id', st.id).eq('payment_mode', 'Credit').is('paid_at', null).is('cancelled_at', null),
      ]);
      const today = (b || []).filter((x) => x.created_at >= t0);
      out[st.id] = {
        today: today.reduce((a, x) => a + +x.total, 0), todayBills: today.length,
        month: (b || []).reduce((a, x) => a + +x.total, 0),
        credit: (cr || []).reduce((a, x) => a + +x.total - +x.advance, 0),
      };
    }));
    setNums(out);
  }
  useEffect(() => { load(); }, [s.stores?.length]);

  async function add(e) {
    e.preventDefault(); setErr('');
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { setErr('Enter the branch\'s 10-digit phone number.'); return; }
    setBusy(true);
    let products = [];
    if (f.copy) {
      const { data } = await supabase.from('products').select('name,price,gst_rate').eq('store_id', s.store.id).eq('active', true).order('name').limit(50);
      products = (data || []).map((p) => ({ name: p.name, price: +p.price, gst_rate: +p.gst_rate }));
    }
    const { error } = await supabase.rpc('create_store', {
      p_name: f.name.trim(), p_owner_name: s.me?.name || s.store.owner_name || '', p_type: f.type, p_city: f.city.trim(), p_phone: phone,
      p_whatsapp: phone, p_gstin: f.gstin.trim().toUpperCase(), p_upi: s.store.upi_id || '', p_plan: s.store.plan_id, p_products: products,
    });
    setBusy(false);
    if (error) { setErr(/phone|unique|duplicate/i.test(error.message) ? 'Another store already uses this phone number. Each branch needs its own number.' : friendly(error)); return; }
    toast('Branch added. TillTalk will approve it soon.');
    setF(null); await s.refresh(); load();
  }

  if (!all) return <><Back title="Branches" /><Loading /></>;
  const total = Object.values(nums).reduce((a, x) => ({ today: a.today + x.today, month: a.month + x.month }), { today: 0, month: 0 });
  return (
    <>
      <Back title="Branches" />
      {(s.stores || []).length > 1 && <div className="kpis">
        <div className="kpi"><span>All branches today</span><b>{inr(total.today)}</b></div>
        <div className="kpi"><span>This month</span><b>{inr(total.month)}</b></div>
      </div>}
      <div className="list">
        {all.map((b) => {
          const n = nums[b.store_id];
          const st = (s.stores || []).find((x) => x.id === b.store_id);
          return (
            <div className="card" key={b.store_id} style={{ gap: 6 }}>
              <div className="row" style={{ alignItems: 'baseline' }}>
                <b style={{ flex: 1 }}>{b.store_name}{st?.city ? ` · ${st.city}` : ''}</b>
                <span className={'tag' + (b.status === 'pending' || b.status === 'suspended' ? ' due' : '')}>{b.store_id === s.store.id ? 'Open now' : STATUS[b.status] || b.status}</span>
              </div>
              {n && <>
                <div className="bx"><span>Today</span><span>{inr(n.today)} · {n.todayBills} bills</span></div>
                <div className="bx"><span>This month</span><span>{inr(n.month)}</span></div>
                {n.credit > 0 && <div className="bx"><span>Credit pending</span><span>{inr(n.credit)}</span></div>}
              </>}
              {st && b.store_id !== s.store.id && <button className="btn ghost" onClick={() => s.switchStore(b.store_id)}>Open this branch</button>}
              {!st && <span className="small mut">{b.status === 'pending' ? 'You can use it once TillTalk approves it.' : 'Not available right now.'}</span>}
            </div>
          );
        })}
      </div>
      {s.role === 'owner' && !f && <button className="btn" onClick={() => setF({ name: s.store.name + ' 2', city: '', phone: '', gstin: s.store.gstin || '', type: s.store.type, copy: true })}>Add a branch</button>}
      {f && <form className="card" onSubmit={add}>
        <h3>New branch</h3>
        <label>Branch name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} /></label>
        <div className="grid2">
          <label>City or area<input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} required /></label>
          <label>Branch phone<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Type<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{STORE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>GSTIN<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value })} maxLength={15} placeholder="Optional" /></label>
        </div>
        <label className="sw"><input type="checkbox" checked={f.copy} onChange={(e) => setF({ ...f, copy: e.target.checked })} /> Copy this store's products and prices (up to 50)</label>
        <p className="small mut" style={{ margin: 0 }}>Each branch has its own bills, stock, staff and plan, and its own phone number. You log in once and switch branches at the top of the screen. Customers are kept per branch. A new branch starts on {s.plan?.name || 'the same'} plan and needs TillTalk's approval.</p>
        {err && <p className="err">{err}</p>}
        <div className="row"><button className="btn" disabled={busy}>{busy ? 'Adding…' : 'Add branch'}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Cancel</button></div>
      </form>}
    </>
  );
}
