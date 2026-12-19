import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { dstr } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

// Goods expiring soon (from the expiry dates entered with purchases).
export default function Expiring() {
  const { store } = useSession();
  const [days, setDays] = useState(60);
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setList(null);
    supabase.rpc('expiring', { p_store: store.id, p_days: days }).then(({ data, error }) => { if (error) setErr(friendly(error)); else setList((data || []).sort((a, b) => a.days_left - b.days_left)); });
  }, [store.id, days]);
  const groups = list ? [['Expired', list.filter((x) => x.days_left < 0)], ['Within 7 days', list.filter((x) => x.days_left >= 0 && x.days_left <= 7)], ['Later', list.filter((x) => x.days_left > 7)]] : [];
  return (
    <>
      <Back title="Expiring soon" />
      <div className="seg">{[30, 60, 90].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} days</button>)}</div>
      {err && <p className="err">{err}</p>}
      {!list ? <Loading /> : <>
        {groups.map(([l, g]) => g.length > 0 && (
          <section key={l}>
            <h3 style={{ color: l === 'Expired' ? 'var(--acc)' : l === 'Within 7 days' ? 'var(--warn)' : undefined }}>{l}</h3>
            <div className="list">
              {g.map((x, k) => (
                <Link key={k} className="item" to={x.product_id ? `/stock/item/${x.product_id}` : '/stock'}>
                  <div className="grow">{x.name}{x.batch ? ` · batch ${x.batch}` : ''}<div className="small mut">{x.days_left < 0 ? `Expired ${-x.days_left} days ago` : x.days_left === 0 ? 'Expires today' : `${x.days_left} days left`} · {dstr(x.expiry)}{x.supplier ? ` · from ${x.supplier}` : ''}</div></div>
                  {x.in_stock != null && <span className="tag">{+x.in_stock} in stock</span>}
                </Link>
              ))}
            </div>
          </section>
        ))}
        {!list.length && <p className="empty">Nothing expiring in the next {days} days.</p>}
      </>}
      <p className="small mut" style={{ margin: 0 }}>Expiry dates come from purchases: enter the batch and expiry when you record goods from a supplier (Stock → Record purchase). Sell soon-to-expire items first, run an offer, or return them to the supplier.</p>
    </>
  );
}
