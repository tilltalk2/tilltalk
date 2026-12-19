import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');

export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });

// Stores and staff sign in with a mobile number. Supabase needs an email
// address with a real domain behind every login, so each mobile becomes a
// "+" sub-address of the TillTalk mailbox, e.g. you+9876543210@gmail.com.
// Stores never see it. Password-reset emails would arrive in that mailbox.
// Switch to one-time codes on WhatsApp later.
const BASE = import.meta.env.VITE_LOGIN_EMAIL || '';
const [LOCAL, DOMAIN] = BASE.split('@');
export const loginEmail = (mobile) => `${LOCAL}+${tenDigits(mobile)}@${DOMAIN}`;
export const mobileFromEmail = (email) => (String(email).match(/\+(\d{10})@/) || [])[1] || '';

export function tenDigits(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

// Turn database errors into plain sentences for shop owners.
export function friendly(err) {
  const m = (err && (err.message || err.error_description)) || String(err || '');
  if (/Invalid login credentials/i.test(m)) return 'That mobile number and password don\'t match.';
  if (/Email not confirmed/i.test(m)) return 'This login isn\'t switched on yet. Please contact TillTalk support.';
  if (/already registered|already been registered/i.test(m)) return 'This mobile number already has a login. Try logging in instead.';
  if (/stores_phone_key/i.test(m)) return 'This mobile number already has a store.';
  if (/Password should be at least/i.test(m)) return 'Use a password of at least 6 characters.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No internet connection. Check your network and try again.';
  if (/row-level security|permission denied|42501/i.test(m)) return m.includes('Only') || m.includes('can') ? m : 'You don\'t have permission to do that.';
  if (/duplicate key.*customers_store_id_phone/i.test(m)) return 'A customer with this mobile number already exists.';
  return m.replace(/^.*?ERROR:\s*/, '');
}

// Call the "staff" server function and turn its errors into plain text.
export async function staffFn(body) {
  const { data, error } = await supabase.functions.invoke('staff', { body });
  if (error) {
    let msg = error.message, fromFn = false;
    try { const j = await error.context.json(); if (j?.error) { msg = j.error; fromFn = true; } } catch { /* keep message */ }
    // Only a missing function (no answer of its own) means it isn't set up; the function's own
    // messages such as "Store owner not found." are shown as they are.
    if (!fromFn && (error.name === 'FunctionsFetchError' || error.context?.status === 404)) {
      msg = navigator.onLine ? 'The staff function isn\'t set up in Supabase yet (see SETUP.md, step 7).' : 'No internet. Try again when you\'re online.';
    }
    throw new Error(msg);
  }
  return data;
}
