import { supabase } from './supabase.js';

// Supabase returns at most 1000 rows per request, so page through.
export async function fetchAll(build, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < page) return out;
  }
}

// Log a message the store sent from its own phone (WhatsApp tap or copied SMS).
export async function logSend({ storeId, customerId, kind, category, ref, userId, channel = 'manual' }) {
  await supabase.from('messages').insert({
    store_id: storeId, customer_id: customerId || null, kind, category, ref: ref || null,
    channel, status: 'sent', created_by: userId, sent_at: new Date().toISOString(),
  });
}

export const DAY = 864e5;
export const startDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const daysBetween = (a, b) => Math.round((startDay(b) - startDay(a)) / DAY);
export const firstName = (n) => (String(n || '').trim().split(/\s+/)[0] || 'there');

// Next birthday from month/day: { days, year }
export function nextBirthday(m, d) {
  if (!m || !d) return null;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  let x = new Date(now.getFullYear(), m - 1, d);
  if (x < now) x = new Date(now.getFullYear() + 1, m - 1, d);
  return { days: Math.round((x - now) / DAY), year: x.getFullYear() };
}

// How often each customer buys each item: { customerId: [{item, gap, last, next}] }
export function buyingCycles(bills) {
  const by = {};
  for (const b of bills) {
    if (!b.customer_id || b.cancelled_at) continue;
    for (const it of b.bill_items || []) {
      if (+it.price <= 0) continue;
      const k = b.customer_id + '\u0001' + it.name;
      (by[k] || (by[k] = [])).push(startDay(b.created_at));
    }
  }
  const out = {};
  for (const k in by) {
    const ds = [...new Set(by[k])].sort((a, b) => a - b);
    if (ds.length < 2) continue;
    const gap = Math.round((ds[ds.length - 1] - ds[0]) / (ds.length - 1) / DAY);
    if (gap < 3) continue;
    const [cid, item] = k.split('\u0001');
    const last = ds[ds.length - 1];
    (out[cid] || (out[cid] = [])).push({ item, gap, last, next: last + gap * DAY });
  }
  for (const c in out) out[c].sort((a, b) => a.next - b.next);
  return out;
}

export const RULES = {
  thanks:  { title: 'Thank-you and feedback', unit: 'day(s) after a purchase', cat: 'util', vars: '{name}, {store}, {amount}' },
  repeat:  { title: 'Repeat-purchase reminders', unit: 'day(s) before they usually buy an item again', cat: 'mkt', vars: '{name}, {store}, {item}' },
  winback: { title: 'Win back customers who stopped coming', unit: 'days without a visit', cat: 'mkt', vars: '{name}, {store}, {days}' },
  bday:    { title: 'Birthday wishes', unit: 'day(s) before the birthday', cat: 'mkt', vars: '{name}, {store}' },
  eyetest: { title: 'Yearly eye-test reminder', unit: 'days after their last eye test', cat: 'util', vars: '{name}, {store}' },
  review:  { title: 'Ask for a Google review', unit: 'day(s) after a purchase (once every 4 months per customer)', cat: 'util', vars: '{name}, {store}, {link}' },
  due:     { title: 'Payment due (credit / udhaar)', unit: 'days, repeating, while a credit bill is unpaid', cat: 'util', vars: '{name}, {store}, {amount}, {date}, {upi}, {paylink} (a UPI payment link is added at the end if you leave {paylink} out)' },
};
