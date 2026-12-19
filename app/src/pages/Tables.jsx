import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, tstr } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

const keyOf = (i) => i.pid || i.name;

// Restaurant: open tables, add items, send kitchen tickets (KOT), then bill.
export default function Tables() { return <Locked id="tables"><TablesInner /></Locked>; }
function TablesInner() {
  const { store } = useSession();
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [label, setLabel] = useState('');
  const n = +(store.settings?.table_count || 10);
  const load = () => supabase.from('tabs').select('*').eq('store_id', store.id).eq('kind', 'table').order('created_at').then(({ data }) => setList(data || []));
  useEffect(() => { load(); const tm = setInterval(load, 15000); return () => clearInterval(tm); }, [store.id]);

  async function open(l) {
    const name = (l || label).trim();
    if (!name) return;
    const ex = list.find((t) => t.label.toLowerCase() === name.toLowerCase());
    if (ex) { nav(`/bill/new?tab=${ex.id}`); return; }
    const { data, error } = await supabase.from('tabs').insert({ store_id: store.id, kind: 'table', label: name.slice(0, 40) }).select('id').single();
    if (error) { toast(friendly(error)); return; }
    nav(`/bill/new?tab=${data.id}`);
  }
  // Kitchen ticket for what was added since the last one
  async function kot(t, all) {
    const sent = t.kot_sent || {};
    const now = {};
    for (const i of t.items || []) now[keyOf(i)] = { name: i.name, qty: (now[keyOf(i)]?.qty || 0) + i.qty };
    const items = all ? Object.values(now) : Object.entries(now).map(([k, v]) => ({ name: v.name, qty: v.qty - (sent[k] || 0) })).filter((x) => x.qty > 0);
    if (!items.length) { toast('Nothing new for the kitchen'); return; }
    const map = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.qty]));
    await supabase.from('tabs').update({ kot_sent: map }).eq('id', t.id);
    nav(`/print/kot/${t.id}?items=${encodeURIComponent(JSON.stringify(items))}${all ? '&all=1' : ''}`);
  }
  async function close(t) {
    if ((t.items || []).length) { toast('Bill the table first, or remove its items.'); return; }
    await supabase.from('tabs').delete().eq('id', t.id); load();
  }
  if (!list) return <><Back title="Tables" /><Loading /></>;
  const free = Array.from({ length: n }, (_, k) => `Table ${k + 1}`).filter((l) => !list.some((t) => t.label === l));
  return (
    <>
      <Back title="Tables" />
      <div className="list">
        {list.map((t) => {
          const total = (t.items || []).reduce((a, i) => a + i.price * i.qty, 0);
          const pending = (t.items || []).some((i) => i.qty > ((t.kot_sent || {})[keyOf(i)] || 0));
          return (
            <div className="card" key={t.id}>
              <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1, fontSize: 18 }}>{t.label}</b><b>{inr(total)}</b></div>
              <span className="small mut">Open since {tstr(t.created_at)} · {(t.items || []).length} items{pending ? ' · new items not sent to kitchen' : ''}</span>
              <div className="row">
                <button className="btn ghost" onClick={() => nav(`/bill/new?tab=${t.id}`)}>Add items / bill</button>
                <button className={'btn ' + (pending ? '' : 'ghost')} onClick={() => kot(t, false)}>KOT</button>
                <button className="chip" onClick={() => kot(t, true)}>Reprint full KOT</button>
                {!(t.items || []).length && <button className="chip" onClick={() => close(t)}>Close</button>}
              </div>
            </div>
          );
        })}
        {!list.length && <p className="empty">No open tables.</p>}
      </div>
      <h3>Open a table</h3>
      <div className="chips">{free.map((l) => <button key={l} className="chip" onClick={() => open(l)}>{l}</button>)}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); open(); }} style={{ gap: 8 }}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Other: e.g. Parcel 3, Terrace 2" aria-label="Table name" style={{ flex: 1 }} maxLength={40} />
        <button className="btn ghost fixed">Open</button>
      </form>
      <p className="small mut" style={{ margin: 0 }}>On the bill screen, tap “Save table” to keep adding later, or “Save bill” when the guests pay. KOT prints only the items added since the last ticket.</p>
    </>
  );
}
