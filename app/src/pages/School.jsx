import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, friendly, tenDigits } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr } from '../lib/format.js';
import { fetchAll } from '../lib/data.js';
import { Back, Loading } from '../lib/ui.jsx';
import { Locked } from '../lib/addons.jsx';

// Schools and coaching classes: students (by parent's mobile) and fees as credit bills.
export default function School() { return <Locked id="school"><SchoolInner /></Locked>; }
function SchoolInner() {
  const { store } = useSession();
  const [cust, setCust] = useState(null);
  const [cls, setCls] = useState('');
  const [f, setF] = useState(null);
  const [fee, setFee] = useState({ name: '', amount: '', classes: [] });
  const [busy, setBusy] = useState('');
  const load = () => fetchAll(() => supabase.from('customers').select('id,name,phone,extra').eq('store_id', store.id).not('extra->students', 'is', null).order('name'))
    .then(setCust).catch((e) => toast(friendly(e)));
  useEffect(() => { load(); }, [store.id]);
  const students = useMemo(() => (cust || []).flatMap((c) => (c.extra?.students || []).map((s, k) => ({ ...s, k, parent: c }))), [cust]);
  const classes = [...new Set(students.map((s) => s.class))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const shown = students.filter((s) => !cls || s.class === cls).sort((a, b) => (a.class + a.roll).localeCompare(b.class + b.roll, 'en', { numeric: true }));

  async function addStudent(e) {
    e.preventDefault();
    const phone = tenDigits(f.phone);
    if (phone.length !== 10) { toast('Enter the parent\'s 10-digit mobile'); return; }
    let { data: c } = await supabase.from('customers').select('id,extra').eq('store_id', store.id).eq('phone', phone).maybeSingle();
    if (!c) {
      const r = await supabase.from('customers').insert({ store_id: store.id, name: f.parent.trim() || `Parent of ${f.student.trim()}`, phone, source: 'school' }).select('id,extra').single();
      if (r.error) { toast(friendly(r.error)); return; }
      c = r.data;
    }
    const list = [...(c.extra?.students || []), { name: f.student.trim(), class: f.class.trim(), roll: f.roll.trim() }];
    const { error } = await supabase.from('customers').update({ extra: { ...(c.extra || {}), students: list } }).eq('id', c.id);
    if (error) { toast(friendly(error)); return; }
    toast('Student added'); setF({ ...f, student: '', roll: '', phone: '', parent: '' }); load();
  }
  async function removeStudent(s) {
    const list = (s.parent.extra.students || []).filter((_, i) => i !== s.k);
    const { error } = await supabase.from('customers').update({ extra: { ...s.parent.extra, students: list.length ? list : null } }).eq('id', s.parent.id);
    if (error) toast(friendly(error)); else load();
  }
  // One credit bill per family for the chosen classes
  async function raise(e) {
    e.preventDefault();
    const amt = +fee.amount;
    if (!fee.name.trim() || !(amt > 0) || !fee.classes.length) { toast('Enter the fee name, amount and classes'); return; }
    const fam = {};
    for (const s of students.filter((x) => fee.classes.includes(x.class))) (fam[s.parent.id] = fam[s.parent.id] || { c: s.parent, kids: [] }).kids.push(s);
    const list = Object.values(fam);
    if (!confirm(`Make ${list.length} fee bills (${inr(amt)} per student)? They count towards your monthly bill limit.`)) return;
    let ok = 0, fail = 0;
    for (const [n, x] of list.entries()) {
      setBusy(`Making bills… ${n + 1} of ${list.length}`);
      const items = x.kids.map((k) => ({ name: `${fee.name.trim()} · ${k.name} (${k.class})`, price: amt, qty: 1, gst_rate: 0, cost: '', product_id: '' }));
      const { error } = await supabase.rpc('create_bill', { p_store: store.id, p_items: items, p_mode: 'Credit', p_customer_phone: x.c.phone, p_customer_name: x.c.name });
      if (error) fail++; else ok++;
    }
    setBusy('');
    toast(`${ok} fee bills made${fail ? `, ${fail} failed` : ''}. Send reminders from Reminders → Credit dues.`);
    setFee({ name: '', amount: '', classes: [] });
  }
  if (!cust) return <><Back title="Students and fees" /><Loading /></>;
  return (
    <>
      <Back title="Students and fees" right={<button className="btn ghost fixed" onClick={() => setF({ student: '', class: cls || '', roll: '', phone: '', parent: '' })}>Add student</button>} />
      {f && <form className="card" onSubmit={addStudent}>
        <div className="grid2">
          <label>Student name<input value={f.student} onChange={(e) => setF({ ...f, student: e.target.value })} required /></label>
          <label>Class / batch<input value={f.class} onChange={(e) => setF({ ...f, class: e.target.value })} list="classes" required placeholder="e.g. 5A" /></label>
          <label>Roll no<input value={f.roll} onChange={(e) => setF({ ...f, roll: e.target.value })} /></label>
          <label>Parent's mobile<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" required /></label>
          <label>Parent's name<input value={f.parent} onChange={(e) => setF({ ...f, parent: e.target.value })} /></label>
        </div>
        <datalist id="classes">{classes.map((c) => <option key={c} value={c} />)}</datalist>
        <div className="row"><button className="btn">Add</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Close</button></div>
      </form>}
      <form className="card" onSubmit={raise}>
        <h3>Raise fees</h3>
        <div className="grid2">
          <label>Fee name<input value={fee.name} onChange={(e) => setFee({ ...fee, name: e.target.value })} placeholder="e.g. Term 2 fee, March tuition" /></label>
          <label>Amount per student (₹)<input value={fee.amount} onChange={(e) => setFee({ ...fee, amount: e.target.value })} type="number" min="1" inputMode="decimal" /></label>
        </div>
        <div className="chips">{classes.map((c) => <button type="button" key={c} className={'chip' + (fee.classes.includes(c) ? ' on' : '')} style={fee.classes.includes(c) ? { borderColor: 'var(--acc)', color: 'var(--acc)' } : null}
          onClick={() => setFee({ ...fee, classes: fee.classes.includes(c) ? fee.classes.filter((x) => x !== c) : [...fee.classes, c] })}>{c} ({students.filter((s) => s.class === c).length})</button>)}</div>
        <button className="btn ghost" disabled={!!busy}>{busy || 'Make fee bills'}</button>
        <span className="small mut">Each family gets one credit bill (brothers and sisters together). Parents can pay by UPI from the WhatsApp reminder; mark cash payments on the bill.</span>
      </form>
      <div className="seg" style={{ flexWrap: 'wrap' }}><button className={!cls ? 'on' : ''} onClick={() => setCls('')}>All</button>{classes.map((c) => <button key={c} className={cls === c ? 'on' : ''} onClick={() => setCls(c)}>{c}</button>)}</div>
      <div className="list">
        {shown.map((s) => (
          <div className="item" key={s.parent.id + s.k} style={{ cursor: 'default' }}>
            <div className="grow">{s.name} <span className="small mut">· {s.class}{s.roll ? ` · roll ${s.roll}` : ''}</span><div className="small mut"><Link to={`/customers/${s.parent.id}`}>{s.parent.name} · {s.parent.phone}</Link></div></div>
            <button className="chip" onClick={() => removeStudent(s)}>Remove</button>
          </div>
        ))}
        {!shown.length && <p className="empty">No students yet. Tap “Add student”.</p>}
      </div>
    </>
  );
}
