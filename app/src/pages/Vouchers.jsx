import { useEffect, useState } from 'react';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, waLink } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const vText = (store, v) => `🎁 *Gift voucher from ${store.name}*\n${v.for_name ? `For ${v.for_name}\n` : ''}Value: *${inr(v.amount)}*\nCode: *${v.code}*${v.valid_until ? `\nValid till ${dstr(v.valid_until)}` : ''}\n\nShow this code at the counter to use it. It can be used over several visits until the value runs out.`;

// Sell gift vouchers; they are used at billing by typing the code.
export default function Vouchers() {
  const { store, can } = useSession();
  const [list, setList] = useState(null);
  const [f, setF] = useState({ amount: '', via: 'Cash', name: '', phone: '', for: '', days: '365' });
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const load = () => supabase.from('vouchers').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(200).then(({ data }) => setList(data || []));
  useEffect(() => { load(); }, [store.id]);
  async function sell(e) {
    e.preventDefault(); setBusy(true);
    const { data, error } = await supabase.rpc('sell_voucher', { p_store: store.id, p_amount: +f.amount, p_via: f.via, p_buyer_name: f.name.trim(), p_buyer_phone: tenDigits(f.phone), p_for_name: f.for.trim(), p_valid_days: +f.days || 0 });
    setBusy(false);
    if (error) { toast(friendly(error)); return; }
    toast(`Voucher ${data} made`);
    const { data: v } = await supabase.from('vouchers').select('*').eq('store_id', store.id).eq('code', data).single();
    setMade(v); setF({ ...f, amount: '', name: '', phone: '', for: '' }); load();
  }
  async function cancel(v) {
    const { error } = await supabase.rpc('cancel_voucher', { p_voucher: v.id });
    if (error) toast(friendly(error)); else { toast('Voucher cancelled'); load(); }
  }
  return (
    <>
      <Back title="Gift vouchers" />
      <form className="card" onSubmit={sell}>
        <h3>Sell a gift voucher</h3>
        <div className="grid2">
          <label>Value (₹)<input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} type="number" min="1" inputMode="decimal" required /></label>
          <label>Paid by<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}><option>Cash</option><option>UPI</option><option>Card</option>{can('settings') && <option value="Free">Free (gift from the shop)</option>}</select></label>
          <label>Bought by<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name" /></label>
          <label>Their mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" placeholder="To send the voucher" /></label>
          <label>For (gift to)<input value={f.for} onChange={(e) => setF({ ...f, for: e.target.value })} placeholder="Optional" /></label>
          <label>Valid for (days)<input value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} type="number" min="0" inputMode="numeric" /></label>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Making…' : 'Make voucher'}</button>
        <span className="small mut">The money counts in today's cash book. The customer (or whoever they gift it to) types the code in “Offer or referral code” when billing.</span>
      </form>
      {made && <div className="card" style={{ borderColor: 'var(--good)' }}>
        <b>Voucher {made.code} · {inr(made.amount)}</b>
        <div className="row">
          {made.buyer_phone && <a className="wa" href={waLink(made.buyer_phone, vText(store, made))} target="_blank" rel="noopener">Send on WhatsApp</a>}
          <button className="btn ghost" onClick={() => { navigator.clipboard?.writeText(vText(store, made)); toast('Copied'); }}>Copy text</button>
        </div>
      </div>}
      <section>
        <h3>Vouchers</h3>
        {!list ? <Loading /> : <div className="list">
          {list.map((v) => (
            <div className="item" key={v.id} style={{ cursor: 'default' }}>
              <div className="grow"><b>{v.code}</b>{v.for_name ? ` · for ${v.for_name}` : ''}<div className="small mut">{dstr(v.created_at)} · {v.paid_via}{v.buyer_name ? ` · ${v.buyer_name}` : ''}{v.valid_until ? ` · till ${dstr(v.valid_until)}` : ''}</div></div>
              <span className={'tag ' + (v.cancelled_at ? 'due' : +v.balance > 0 ? 'ok' : '')}>{v.cancelled_at ? 'Cancelled' : +v.balance > 0 ? `${inr(v.balance)} left` : 'Used'}</span>
              {v.buyer_phone && !v.cancelled_at && <a className="chip" href={waLink(v.buyer_phone, vText(store, v))} target="_blank" rel="noopener">Send</a>}
              {can('settings') && !v.cancelled_at && +v.balance === +v.amount && <button className="chip" onClick={() => cancel(v)}>Cancel</button>}
            </div>
          ))}
          {!list.length && <p className="empty">No vouchers yet. They make great festival and birthday gifts.</p>}
        </div>}
      </section>
    </>
  );
}
