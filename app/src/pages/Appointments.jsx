import { useEffect, useState } from 'react';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { dstr, tstr, localDate, waLink } from '../lib/format.js';
import { Back, Loading } from '../lib/ui.jsx';

const STATUS = { requested: 'Asked online', confirmed: 'Confirmed', done: 'Done', cancelled: 'Cancelled', 'no-show': 'Didn\'t come' };

// Appointments: booked at the counter or asked for online, confirmed by the shop.
export default function Appointments() {
  const { store } = useSession();
  const [day, setDay] = useState(localDate());
  const [list, setList] = useState(null);
  const [asked, setAsked] = useState([]);
  const [f, setF] = useState(null);
  const services = store.settings?.services || [];
  const load = () => {
    const a = new Date(day + 'T00:00:00'), b = new Date(day + 'T23:59:59');
    supabase.from('appointments').select('*').eq('store_id', store.id).gte('starts_at', a.toISOString()).lte('starts_at', b.toISOString()).order('starts_at').then(({ data }) => setList(data || []));
    supabase.from('appointments').select('*').eq('store_id', store.id).eq('status', 'requested').gte('starts_at', new Date().toISOString()).order('starts_at').then(({ data }) => setAsked(data || []));
  };
  useEffect(() => { load(); }, [store.id, day]);

  async function setStatus(a, status) {
    const { error } = await supabase.from('appointments').update({ status }).eq('id', a.id);
    if (error) toast(friendly(error)); else load();
  }
  async function add(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { toast('Enter a 10-digit mobile number'); return; }
    const at = new Date(`${f.date}T${f.time}:00`);
    const { data: cust } = await supabase.from('customers').select('id').eq('store_id', store.id).eq('phone', phone).maybeSingle();
    const { error } = await supabase.from('appointments').insert({ store_id: store.id, customer_id: cust?.id || null, name: f.name.trim(), phone, service: f.service.trim(), starts_at: at.toISOString(), minutes: +f.mins || 30, staff_name: f.staff.trim(), note: f.note.trim() });
    if (error) { toast(friendly(error)); return; }
    toast('Appointment saved'); setF(null); setDay(f.date); load();
  }
  const msg = (a, kind) => kind === 'confirm'
    ? `Hi ${a.name.split(' ')[0]}, your appointment at ${store.name} is confirmed for ${dstr(a.starts_at)} at ${tstr(a.starts_at)}${a.service ? ` (${a.service})` : ''}. See you then!`
    : `Hi ${a.name.split(' ')[0]}, a reminder of your appointment at ${store.name} on ${dstr(a.starts_at)} at ${tstr(a.starts_at)}${a.service ? ` for ${a.service}` : ''}. Reply if you need to change it.`;
  const Row = ({ a }) => (
    <div className="card" style={{ borderColor: a.status === 'requested' ? 'var(--warn)' : undefined, opacity: ['cancelled', 'no-show'].includes(a.status) ? 0.6 : 1 }}>
      <div className="row" style={{ alignItems: 'baseline' }}><b style={{ flex: 1 }}>{tstr(a.starts_at)} · {a.name}</b><span className={'tag ' + (a.status === 'confirmed' || a.status === 'done' ? 'ok' : a.status === 'requested' ? 'due' : '')}>{STATUS[a.status]}</span></div>
      <span className="small mut">{dstr(a.starts_at)} · {a.phone}{a.service ? ` · ${a.service}` : ''}{a.staff_name ? ` · with ${a.staff_name}` : ''}{a.note ? ` · ${a.note}` : ''}</span>
      <div className="chips">
        {a.status === 'requested' && <><button className="chip" onClick={() => setStatus(a, 'confirmed')}>Confirm</button><a className="chip" href={waLink(a.phone, msg(a, 'confirm'))} target="_blank" rel="noopener" onClick={() => setStatus(a, 'confirmed')}>Confirm on WhatsApp</a><button className="chip" onClick={() => setStatus(a, 'cancelled')}>Decline</button></>}
        {a.status === 'confirmed' && <><a className="chip" href={waLink(a.phone, msg(a, 'remind'))} target="_blank" rel="noopener">Send reminder</a><button className="chip" onClick={() => setStatus(a, 'done')}>Done</button><button className="chip" onClick={() => setStatus(a, 'no-show')}>Didn't come</button><button className="chip" onClick={() => setStatus(a, 'cancelled')}>Cancel</button></>}
      </div>
    </div>
  );
  return (
    <>
      <Back title="Appointments" right={<button className="btn ghost fixed" onClick={() => setF({ name: '', phone: '', service: services[0] || '', date: day, time: '11:00', mins: String(store.settings?.slot_minutes || 30), staff: '', note: '' })}>Add</button>} />
      {asked.length > 0 && <><h3>Asked online: please confirm</h3>{asked.map((a) => <Row key={a.id} a={a} />)}</>}
      {f && <form className="card" onSubmit={add}>
        <h3>New appointment</h3>
        <div className="grid2">
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label>Mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Service<input value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} list="svc" /></label>
          <label>With (staff)<input value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} placeholder="Optional" /></label>
          <label>Date<input type="date" value={f.date} min={localDate()} onChange={(e) => setF({ ...f, date: e.target.value })} required /></label>
          <label>Time<input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required /></label>
          <label>Minutes<input type="number" min="5" max="600" value={f.mins} onChange={(e) => setF({ ...f, mins: e.target.value })} /></label>
          <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        </div>
        <datalist id="svc">{services.map((s) => <option key={s} value={s} />)}</datalist>
        <div className="row"><button className="btn">Save</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button></div>
      </form>}
      <label>Day<input type="date" value={day} onChange={(e) => setDay(e.target.value || localDate())} /></label>
      {!list ? <Loading /> : <>
        {list.filter((a) => a.status !== 'requested').map((a) => <Row key={a.id} a={a} />)}
        {!list.filter((a) => a.status !== 'requested').length && <p className="empty">No appointments on this day.</p>}
      </>}
      {!store.settings?.booking_on && <p className="small mut" style={{ margin: 0 }}>Let customers book online: Settings → Online shop page and booking.</p>}
    </>
  );
}
