import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { inr, localDate, dstr, tstr } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function month(off) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return { from: localDate(d), to: localDate(end) > localDate() ? localDate() : localDate(end), label: `${MON[d.getMonth()]} ${d.getFullYear()}` };
}
const ROLE = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier' };

// Sales, commission and attendance per staff member (owner/manager).
export default function StaffReport() {
  const { store } = useSession();
  const today = { from: localDate(), to: localDate(), label: 'Today' };
  const presets = [today, month(0), month(-1)];
  const [r, setR] = useState(presets[1]);
  const [rows, setRows] = useState(null);
  const [att, setAtt] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null); setErr('');
    Promise.all([
      supabase.rpc('staff_report', { p_store: store.id, p_from: r.from, p_to: r.to }),
      supabase.from('attendance').select('*').eq('store_id', store.id).gte('day', r.from).lte('day', r.to).order('in_at', { ascending: false }).limit(300),
    ]).then(([a, b]) => { if (a.error) setErr(friendly(a.error)); else setRows(a.data || []); setAtt(b.data || []); });
  }, [r.from, r.to, store.id]);
  const tot = (rows || []).reduce((a, x) => ({ sales: a.sales + +x.sales, com: a.com + +x.commission }), { sales: 0, com: 0 });
  return (
    <>
      <Back title="Staff report" />
      <div className="seg">{presets.map((p) => <button key={p.label} className={r.label === p.label ? 'on' : ''} onClick={() => setR(p)}>{p.label}</button>)}</div>
      {err && <p className="err">{err}</p>}
      {!rows && !err && <Loading />}
      {rows && <>
        <div className="kpis">
          <div className="kpi"><span>Sales</span><b>{inr(tot.sales)}</b></div>
          <div className="kpi"><span>Commission to pay</span><b>{inr(tot.com)}</b></div>
        </div>
        <div className="list">
          {rows.map((x) => (
            <div className="card" key={x.user_id} style={{ gap: 6 }}>
              <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{x.name || '—'}</b><span className="small mut">{ROLE[x.role]}{!x.active ? ' · blocked' : ''}</span></div>
              <div className="bx"><span>Bills</span><span>{x.bills}{x.cancelled ? ` (+${x.cancelled} cancelled)` : ''}</span></div>
              <div className="bx"><span>Sales</span><span>{inr(x.sales)}</span></div>
              {x.bills > 0 && <div className="bx"><span>Average bill</span><span>{inr(x.sales / x.bills)}</span></div>}
              {+x.discounts > 0 && <div className="bx"><span>Discounts given</span><span>{inr(x.discounts)}</span></div>}
              {+x.commission_pct > 0 && <div className="bx"><b>Commission ({+x.commission_pct}% of {inr(x.sales_ex_gst)})</b><b>{inr(x.commission)}</b></div>}
              <div className="bx"><span>Days present</span><span>{x.days}{+x.hours ? ` · ${x.hours} hours` : ''}</span></div>
            </div>
          ))}
        </div>
        <p className="small mut" style={{ margin: 0 }}>Set each person's commission in Settings → Staff logins. Staff mark attendance with “Start my day” on their Home screen.</p>
        {att.length > 0 && <section>
          <h3>Attendance</h3>
          <div className="list">
            {att.map((a) => <div className="item" key={a.id} style={{ cursor: 'default' }}><div className="grow">{a.name}<div className="small mut">{dstr(a.day)}</div></div><span className="small">{tstr(a.in_at)} – {a.out_at ? tstr(a.out_at) : 'still in'}</span></div>)}
          </div>
        </section>}
      </>}
    </>
  );
}
