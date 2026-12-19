import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession, toast } from '../lib/session.jsx';
import { inr, dstr, fill, waLink } from '../lib/format.js';
import { fetchAll, logSend, DAY, startDay, daysBetween, firstName, nextBirthday, buyingCycles, RULES } from '../lib/data.js';
import { Back, Loading, Icon } from '../lib/ui.jsx';
import { payLink } from './BillView.jsx';

// Works out which reminders are due today from the store's own records.
function buildOutbox({ store, rules, customers, stats, bills, cycleRows = [], sent, rx = [] }) {
  const now = Date.now(), today = startDay(now), out = [];
  const C = Object.fromEntries(customers.map((c) => [c.id, c]));
  const S = Object.fromEntries(stats.map((s) => [s.customer_id, s]));
  const lastMsg = {};
  for (const m of sent) if (m.customer_id) {
    const k = m.kind + '|' + m.customer_id; lastMsg[k] = Math.max(lastMsg[k] || 0, new Date(m.created_at).getTime());
  }
  const sentRef = new Set(sent.map((m) => m.kind + '|' + m.ref));
  const cycles = {};
  for (const c of cycleRows) {
    const last = new Date(c.last + 'T00:00:00').getTime();
    (cycles[c.customer_id] || (cycles[c.customer_id] = [])).push({ item: c.item, gap: +c.gap, last, next: last + +c.gap * DAY });
  }
  for (const k in cycles) cycles[k].sort((a, b) => a.next - b.next);
  const add = (rule, cu, ref, vars) => out.push({
    kind: rule.kind, cat: RULES[rule.kind].cat, cu, ref,
    text: fill(rule.message, { name: firstName(cu.name), store: store.name, upi: store.upi_id || 'our UPI ID', ...vars }),
  });
  for (const r of rules) {
    if (!r.enabled || !RULES[r.kind]) continue;
    const N = Math.max(0, +r.days || 0);
    if (r.kind === 'thanks') for (const b of bills) {
      const cu = C[b.customer_id]; if (!cu || cu.opted_out) continue;
      const age = daysBetween(b.created_at, now);
      if (age >= N && age <= N + 2 && !sentRef.has('thanks|' + b.id)) add(r, cu, b.id, { amount: inr(b.total) });
    }
    if (r.kind === 'review' && store.settings?.review_url) {
      const asked = new Set();
      for (const b of bills) {
        const cu = C[b.customer_id]; if (!cu || cu.opted_out || asked.has(cu.id)) continue;
        const age = daysBetween(b.created_at, now);
        if (age < N || age > N + 2 || sentRef.has('review|' + b.id)) continue;
        if (now - (lastMsg['review|' + cu.id] || 0) < 120 * DAY) continue;
        asked.add(cu.id); add(r, cu, b.id, { link: store.settings.review_url });
      }
    }
    if (r.kind === 'eyetest' && (store.packs || []).includes('eyes')) {
      const last = {};
      for (const p of rx) last[p.customer_id] = Math.max(last[p.customer_id] || 0, new Date(p.tested_on).getTime());
      for (const [cid, t] of Object.entries(last)) {
        const cu = C[cid]; if (!cu || cu.opted_out) continue;
        if (Math.floor((now - t) / DAY) >= N && (lastMsg['eyetest|' + cid] || 0) < t) add(r, cu, cid + ':' + startDay(t), {});
      }
    }
    if (r.kind === 'winback') for (const cu of customers) {
      const s = S[cu.id]; if (cu.opted_out || !s?.last_visit) continue;
      const last = new Date(s.last_visit).getTime(), age = Math.floor((now - last) / DAY);
      if (age >= N && (lastMsg['winback|' + cu.id] || 0) < last) add(r, cu, cu.id + ':' + startDay(last), { days: age });
    }
    if (r.kind === 'bday') for (const cu of customers) {
      if (cu.opted_out) continue;
      const b = nextBirthday(cu.birth_month, cu.birth_day);
      if (b && b.days <= N && !sentRef.has('bday|' + cu.id + ':' + b.year)) add(r, cu, cu.id + ':' + b.year, {});
    }
    if (r.kind === 'due') for (const b of bills) {
      if (b.payment_mode !== 'Credit' || b.paid_at) continue;
      const cu = C[b.customer_id]; if (!cu) continue;
      const age = Math.floor((now - new Date(b.created_at)) / DAY); if (age < N) continue;
      const ref = b.id + ':' + Math.floor(age / Math.max(N, 1));
      if (!sentRef.has('due|' + ref)) {
        const link = payLink(store, b);
        add(r, cu, ref, { amount: inr(b.total - b.advance), date: dstr(b.created_at), paylink: link });
        const o = out[out.length - 1];
        if (link && !r.message.includes('{paylink}')) o.text += `\nPay by UPI: ${link}`;
      }
    }
    if (r.kind === 'repeat') for (const cu of customers) {
      if (cu.opted_out || !cycles[cu.id]) continue;
      const x = cycles[cu.id].find((y) => today >= y.next - N * DAY && today <= y.next + 7 * DAY && !sentRef.has('repeat|' + cu.id + ':' + y.item + ':' + y.last));
      if (x) add(r, cu, cu.id + ':' + x.item + ':' + x.last, { item: x.item });
    }
  }
  return out;
}

export default function Reminders() {
  const { store, plan, user, can } = useSession();
  const [d, setD] = useState(null);
  const [done, setDone] = useState(new Set());

  async function load() {
    try {
      const since = new Date(Date.now() - 400 * DAY).toISOString();
      const [rules, customers, stats, bills, sent, rx] = await Promise.all([
        supabase.from('reminder_rules').select('*').eq('store_id', store.id).then((r) => r.data || []),
        fetchAll(() => supabase.from('customers').select('id,name,phone,birth_month,birth_day,opted_out,sms_only').eq('store_id', store.id).order('id')),
        fetchAll(() => supabase.from('customer_stats').select('customer_id,last_visit').eq('store_id', store.id).order('customer_id')),
        // recent bills, unpaid credit bills and buying cycles, worked out in the database
        supabase.rpc('reminder_feed', { p_store: store.id }).then((r) => { if (r.error) throw r.error; return r.data; }),
        fetchAll(() => supabase.from('messages').select('kind,ref,customer_id,created_at').eq('store_id', store.id).gte('created_at', since).order('created_at')),
        (store.packs || []).includes('eyes') ? fetchAll(() => supabase.from('prescriptions').select('customer_id,tested_on').eq('store_id', store.id).order('id')) : Promise.resolve([]),
      ]);
      setD({ rules, customers, stats, bills: bills.bills || [], cycleRows: bills.cycles || [], sent, rx });
    } catch (e) { toast(friendly(e)); setD({ error: true }); }
  }
  useEffect(() => { load(); }, [store.id]);

  const outbox = useMemo(() => (d && !d.error ? buildOutbox({ store, ...d }) : []), [d, store]);

  if (plan && !plan.auto_reminders) return <><Back title="Reminders" /><Upgrade what="Reminders" /></>;
  if (!d) return <><Back title="Reminders" /><Loading /></>;
  if (d.error) return <><Back title="Reminders" /><p className="err">Couldn't load reminders. Check your internet and try again.</p></>;

  const todo = outbox.filter((o) => !done.has(o.kind + '|' + o.ref));
  async function sent(o, channel) {
    setDone((s) => new Set(s).add(o.kind + '|' + o.ref));
    await logSend({ storeId: store.id, customerId: o.cu.id, kind: o.kind, category: o.cat, ref: o.ref, userId: user.id, channel });
  }
  async function copySms(o) {
    try { await navigator.clipboard.writeText(o.text); toast(`Copied. Paste it into an SMS to ${o.cu.phone}`); } catch { toast('Couldn\'t copy here'); return; }
    sent(o, 'sms');
  }

  return (
    <>
      <Back title="Reminders" />
      <section className="card">
        <div className="row" style={{ alignItems: 'baseline' }}>
          <h3 style={{ flex: '1 1 auto' }}>Ready to send today</h3>
          <span className="tag fixed">{todo.length}</span>
        </div>
        {todo.map((o) => (
          <div key={o.kind + o.ref} style={{ display: 'grid', gap: 6, padding: '12px 0', borderTop: '1px solid var(--line)' }}>
            <div><span className="tag">{RULES[o.kind].title}</span> <b>{o.cu.name}</b></div>
            <p className="small mut" style={{ margin: 0 }}>{o.text}</p>
            {o.cu.sms_only
              ? <button className="wa" onClick={() => copySms(o)}>Copy SMS</button>
              : <a className="wa" href={waLink(o.cu.phone, o.text)} target="_blank" rel="noopener" onClick={() => sent(o, 'manual')}><Icon.wa /> Send on WhatsApp</a>}
          </div>
        ))}
        {!todo.length && <p className="empty">All caught up. New reminders appear here as they fall due.</p>}
        <p className="note">Tap Send to open each message in WhatsApp on this phone. Once automatic WhatsApp sending is switched on, these go out by themselves every morning.</p>
      </section>
      <h3>Automatic rules</h3>
      {can('rules')
        ? ['thanks', 'review', 'repeat', 'winback', 'bday', 'due', ...((store.packs || []).includes('eyes') ? ['eyetest'] : [])].map((k) => {
          const r = d.rules.find((x) => x.kind === k) || (k === 'review' ? REVIEW_DEFAULT(store.id) : null);
          return r ? <RuleForm key={k} rule={r} onSaved={load} /> : null;
        })
        : <p className="mut" style={{ margin: 0 }}>Only the owner or a manager can change these rules.</p>}
    </>
  );
}

const REVIEW_DEFAULT = (storeId) => ({
  store_id: storeId, kind: 'review', enabled: false, days: 1,
  message: 'Hi {name}, thank you for shopping at {store}! If you were happy with us, could you spare a minute to leave a Google review? It really helps a small business: {link}',
});

function RuleForm({ rule, onSaved }) {
  const { store } = useSession();
  const [f, setF] = useState({ enabled: rule.enabled, days: rule.days, message: rule.message });
  const meta = RULES[rule.kind];
  async function save(patch) {
    const row = { ...f, ...patch, days: Math.max(0, Math.min(730, +((patch?.days ?? f.days)) || 0)) };
    const { error } = await supabase.from('reminder_rules').upsert({ store_id: rule.store_id, kind: rule.kind, ...row });
    if (error) toast(friendly(error)); else { toast('Rule saved'); onSaved(); }
  }
  return (
    <form className="card" style={f.enabled ? null : { opacity: .65 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label className="sw"><input type="checkbox" checked={f.enabled} onChange={(e) => { setF({ ...f, enabled: e.target.checked }); save({ enabled: e.target.checked }); }} /> <b>{meta.title}</b></label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink)' }}>Send
        <input type="number" min="0" max="730" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} style={{ width: 80 }} aria-label="Days" /> {meta.unit}
      </label>
      {rule.kind === 'review' && !store.settings?.review_url && <p className="small" style={{ margin: 0, color: 'var(--warn)' }}>Add your Google review link in <Link to="/settings">Settings → Loyalty, referrals and reviews</Link> first.</p>}
      <textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} maxLength={1000} aria-label="Message" />
      <div className="row" style={{ alignItems: 'center' }}>
        <span className="small mut">Fills in {meta.vars}</span>
        <button className="btn ghost fixed">Save</button>
      </div>
    </form>
  );
}

export function Upgrade({ what }) {
  return (
    <div className="card">
      <h3>{what} aren't part of your plan</h3>
      <p className="mut" style={{ margin: 0 }}>Upgrade your plan to use {what.toLowerCase()}.</p>
      <Link className="btn" to="/settings">See plans</Link>
    </div>
  );
}
