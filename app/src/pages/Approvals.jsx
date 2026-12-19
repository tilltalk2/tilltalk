import { useEffect, useState } from 'react';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, ago, tstr } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

// Owner/manager: say yes or no to discounts staff asked for.
export default function Approvals() {
  const { store } = useSession();
  const [list, setList] = useState(null);
  const load = () => supabase.from('discount_asks').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(50).then(({ data }) => setList(data || []));
  useEffect(() => { load(); const tm = setInterval(load, 10000); return () => clearInterval(tm); }, [store.id]);
  async function decide(a, yes) {
    const { error } = await supabase.rpc('decide_discount', { p_ask: a.id, p_yes: yes });
    if (error) toast(friendly(error)); else { toast(yes ? 'Approved' : 'Said no'); load(); }
  }
  if (!list) return <><Back title="Discount requests" /><Loading /></>;
  const waiting = list.filter((a) => a.status === 'waiting' && new Date(a.created_at) > Date.now() - 6 * 36e5);
  return (
    <>
      <Back title="Discount requests" />
      <p className="mut" style={{ margin: 0 }}>When a cashier wants to give more than the discount you allow (Settings → Controls), they ask here. Their bill screen updates as soon as you answer.</p>
      <div className="list">
        {waiting.map((a) => (
          <div className="card" key={a.id} style={{ borderColor: 'var(--warn)' }}>
            <b>{a.asked_by_name} wants to give {inr(a.amount)} off a {inr(a.bill_value)} bill ({Math.round((a.amount / a.bill_value) * 100)}%)</b>
            <span className="small mut">{ago(a.created_at)}, {tstr(a.created_at)}{a.note ? ` · ${a.note}` : ''}</span>
            <div className="row"><button className="btn" onClick={() => decide(a, true)}>Yes, allow it</button><button className="btn ghost" onClick={() => decide(a, false)}>No</button></div>
          </div>
        ))}
        {!waiting.length && <p className="empty">Nothing waiting.</p>}
      </div>
      <h3>Earlier</h3>
      <div className="list">
        {list.filter((a) => !waiting.includes(a)).map((a) => (
          <div className="item" key={a.id} style={{ cursor: 'default' }}>
            <div className="grow">{a.asked_by_name}: {inr(a.amount)} off {inr(a.bill_value)}<div className="small mut">{ago(a.created_at)} · {a.decided_by_name ? `answered by ${a.decided_by_name}` : 'not answered'}</div></div>
            <span className={'tag ' + (a.status === 'no' ? 'due' : a.status === 'waiting' ? '' : 'ok')}>{a.status === 'used' ? 'Used' : a.status === 'yes' ? 'Yes' : a.status === 'no' ? 'No' : 'Expired'}</span>
          </div>
        ))}
      </div>
    </>
  );
}
