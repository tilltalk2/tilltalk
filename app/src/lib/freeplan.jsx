// Free plan and trial limits: days left, bills left, WhatsApp messages left.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from './supabase.js';
import { toast } from './session.jsx';

let cur = { store: null, st: null };
const subs = new Set();
const tell = () => subs.forEach((f) => f(cur.st));

export async function refreshFree(storeId = cur.store) {
  if (!storeId) return null;
  cur.store = storeId;
  const { data, error } = await supabase.rpc('free_status', { p_store: storeId });
  cur.st = error ? null : data;   // before database script 17, there are no free limits
  tell();
  return cur.st;
}
export function useFree(storeId) {
  const [st, setSt] = useState(cur.store === storeId ? cur.st : null);
  useEffect(() => {
    subs.add(setSt);
    if (cur.store !== storeId || !cur.st) refreshFree(storeId);
    return () => subs.delete(setSt);
  }, [storeId]);
  return st;
}

const waLeft = () => (cur.st?.free_plan && cur.st.wa_max != null ? cur.st.wa_max - cur.st.wa_used : Infinity);
// True if a WhatsApp message may go out now; counts it on the Free plan.
export function waAllowed() {
  if (!cur.st?.free_plan) return true;
  if (waLeft() <= 0) { toast(`You've used the ${cur.st.wa_max} WhatsApp messages in the Free plan. Choose a plan in Settings to keep sending.`); return false; }
  cur.st = { ...cur.st, wa_used: cur.st.wa_used + 1 }; tell();
  supabase.rpc('use_free_wa', { p_store: cur.store }).then(({ error }) => { if (error) refreshFree(); });
  return true;
}
// Every WhatsApp link and window in the shop's app goes through the Free plan count.
let installed = false;
export function installWaGate() {
  if (installed) return; installed = true;
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href*="wa.me/"]');
    if (a && !waAllowed()) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  const open = window.open.bind(window);
  window.open = (url, ...rest) => (typeof url === 'string' && url.includes('wa.me/') && !waAllowed() ? null : open(url, ...rest));
}

// Card on the home screen (and a short one on the bill screen) while a shop is on the Free plan or a trial.
export function FreeBanner({ storeId, compact }) {
  const st = useFree(storeId);
  if (!st?.limited) return null;
  const billsLeft = st.bills_max ? Math.max(0, st.bills_max - st.bills_used) : null;
  const wa = st.wa_max != null ? Math.max(0, st.wa_max - st.wa_used) : null;
  const over = st.ended || billsLeft === 0;
  if (compact && !over && (st.days_left == null || st.days_left > 2) && (billsLeft == null || billsLeft > 5)) return null;
  const what = st.free_plan ? 'Free plan' : 'Free trial';
  return (
    <Link to="/settings/plan" className={'card freebar' + (over ? ' over' : '')} style={{ textDecoration: 'none', color: 'inherit' }}>
      <b>{over
        ? (st.ended ? `Your ${what.toLowerCase()} has ended` : `You've used all ${st.bills_max} bills in the Free plan`)
        : `${what}: ${st.days_left == null ? '' : st.days_left <= 0 ? 'last day' : `${st.days_left} day${st.days_left === 1 ? '' : 's'} left`}`}</b>
      {!over && (billsLeft != null || wa != null) && (
        <div className="freemeters">
          {billsLeft != null && <Meter label="Bills" left={billsLeft} max={st.bills_max} />}
          {wa != null && <Meter label="WhatsApp" left={wa} max={st.wa_max} />}
        </div>
      )}
      <span className="small mut">{over ? 'Your bills and customers are safe. Choose a plan to keep billing.' : 'Choose a plan any time to keep billing without limits.'}</span>
      <span className="btn" style={{ justifySelf: 'start' }}>Choose a plan</span>
    </Link>
  );
}
const Meter = ({ label, left, max }) => (
  <div className="meter">
    <span className="small">{label}: <b>{left}</b> of {max} left</span>
    <span className="bar"><span style={{ width: `${Math.max(0, Math.min(100, (left / max) * 100))}%` }} /></span>
  </div>
);
