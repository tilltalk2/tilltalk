import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { ago, tstr } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

// Owner only: staff cancelled or edited bills, big discounts, deleted customers, cash short.
export default function Alerts() {
  const { store } = useSession();
  const [list, setList] = useState(null);
  useEffect(() => {
    supabase.from('alerts').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(200).then(async ({ data }) => {
      setList(data || []);
      const unread = (data || []).filter((a) => !a.read_at).map((a) => a.id);
      if (unread.length) await supabase.from('alerts').update({ read_at: new Date().toISOString() }).in('id', unread);
    });
  }, [store.id]);
  if (!list) return <><Back title="Alerts" /><Loading /></>;
  return (
    <>
      <Back title="Alerts" />
      <p className="mut" style={{ margin: 0 }}>You're told here when staff cancel or edit a bill, give a big discount, delete a customer, or close the day with cash missing.</p>
      <div className="list">
        {list.map((a) => (
          <div className="item" key={a.id} style={{ cursor: 'default', alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="small mut">{!a.read_at && <span className="tag due" style={{ marginRight: 6 }}>New</span>}{ago(a.created_at)}, {tstr(a.created_at)}</div>
              <div>{a.text}</div>
            </div>
            {a.bill_id && <Link className="chip" to={`/bill/${a.bill_id}`}>View bill</Link>}
          </div>
        ))}
        {!list.length && <p className="empty">No alerts. All quiet.</p>}
      </div>
    </>
  );
}
