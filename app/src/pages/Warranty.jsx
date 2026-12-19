import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { dstr, localDate, waLink } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

const until = (at, m) => { const d = new Date(at); d.setMonth(d.getMonth() + m); return d; };

export default function Warranty() { return <><Back title="Serial numbers and warranty" /><Locked id="warranty"><WarrantyPage /></Locked></>; }

// Find a sale by IMEI/serial, and warranties ending soon.
function WarrantyPage() {
  const { store } = useSession();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [soon, setSoon] = useState(null);
  useEffect(() => {
    supabase.from('bill_items').select('name,serial,warranty_months,bill:bills!inner(id,bill_no,created_at,cancelled_at,customer:customers!bills_customer_id_fkey(id,name,phone))')
      .eq('store_id', store.id).not('warranty_months', 'is', null).gte('bill.created_at', new Date(Date.now() - 125 * 30 * 864e5).toISOString()).limit(2000)
      .then(({ data }) => {
        const now = Date.now(), lim = now + 30 * 864e5;
        setSoon((data || []).filter((i) => !i.bill.cancelled_at).map((i) => ({ ...i, end: until(i.bill.created_at, i.warranty_months) })).filter((i) => i.end >= now && i.end <= lim).sort((a, b) => a.end - b.end));
      });
  }, [store.id]);
  async function search(e) {
    e.preventDefault();
    const s = q.trim().replace(/[%_,()]/g, '');
    if (s.length < 3) return;
    const { data } = await supabase.from('bill_items').select('name,serial,warranty_months,bill:bills!inner(id,bill_no,created_at,cancelled_at,customer:customers!bills_customer_id_fkey(id,name,phone))')
      .eq('store_id', store.id).ilike('serial', `%${s}%`).limit(20);
    setHits(data || []);
  }
  const Row = ({ i }) => {
    const end = i.warranty_months ? until(i.bill.created_at, i.warranty_months) : null;
    const ok = end && end >= new Date();
    return (
      <div className="card">
        <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{i.name}</b>{end && <span className={'tag ' + (ok ? 'ok' : 'due')}>{ok ? `Warranty till ${dstr(end)}` : `Warranty ended ${dstr(end)}`}</span>}</div>
        <span className="small mut">{i.serial ? `Serial ${i.serial} · ` : ''}<Link to={`/bill/${i.bill.id}`}>Bill #{i.bill.bill_no}</Link> on {dstr(i.bill.created_at)}{i.bill.cancelled_at ? ' (cancelled)' : ''}{i.bill.customer ? ` · ${i.bill.customer.name} ${i.bill.customer.phone}` : ''}</span>
        {i.bill.customer && end && ok && <a className="chip" style={{ justifySelf: 'start' }} target="_blank" rel="noopener"
          href={waLink(i.bill.customer.phone, `Hi ${i.bill.customer.name.split(' ')[0]}, the warranty on your ${i.name}${i.serial ? ` (${i.serial})` : ''} from ${store.name} ends on ${dstr(end)}. If anything needs checking, bring it in before then. We also offer extended protection; ask us!`)}>Send warranty reminder</a>}
      </div>
    );
  };
  return (
    <>
      <form className="row" onSubmit={search} style={{ gap: 8 }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="IMEI or serial number" aria-label="IMEI or serial number" style={{ flex: 1 }} inputMode="search" />
        <button className="btn fixed">Find</button>
      </form>
      {hits && (hits.length ? hits.map((i, k) => <Row key={k} i={i} />) : <p className="empty">No sale with that serial number.</p>)}
      <h3>Warranty ending in the next 30 days</h3>
      {!soon ? <Loading /> : soon.length ? soon.map((i, k) => <Row key={k} i={i} />) : <p className="empty">None.</p>}
      <p className="small mut" style={{ margin: 0 }}>Turn on “Ask for serial / IMEI” and a warranty period for products in Settings → Products. The bill screen then asks for the serial number of each one sold.</p>
    </>
  );
}
