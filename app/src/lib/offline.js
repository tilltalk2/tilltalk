// Bills made without internet wait on this phone and are sent when the
// connection comes back. Each has its own reference, so sending twice
// never makes two bills.
import { supabase } from './supabase.js';

const KEY = 'tt_queue';
const subs = new Set();
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage full */ } subs.forEach((f) => f(q)); };

export const newRef = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^A-Za-z0-9_-]/g, '');
export const queued = () => read();
export const onQueue = (f) => { subs.add(f); return () => subs.delete(f); };

// A failure caused by no connection, as opposed to the server refusing.
export const isNetErr = (e) => !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network|fetch/i.test(e?.message || String(e || ''));

export function enqueue(args, info) {
  const q = read();
  if (!q.some((x) => x.args.p_client_ref === args.p_client_ref)) q.push({ args, info, made_at: args.p_made_at, error: null });
  write(q);
}
export function dropQueued(ref) { write(read().filter((x) => x.args.p_client_ref !== ref)); }

let running = false;
export async function syncQueue() {
  if (running || !navigator.onLine) return;
  const q = read(); if (!q.length) return;
  running = true;
  let sent = 0;
  try {
    for (const item of q) {
      const { error } = await supabase.rpc('create_bill', item.args);
      if (!error) { dropQueued(item.args.p_client_ref); sent++; continue; }
      if (isNetErr(error)) break;
      write(read().map((x) => (x.args.p_client_ref === item.args.p_client_ref ? { ...x, error: error.message } : x)));
    }
  } finally { running = false; }
  return sent;
}

// Products for the bill screen, kept per store for offline use.
export const saveProducts = (storeId, list) => { try { localStorage.setItem('tt_products_' + storeId, JSON.stringify(list)); } catch { /* full */ } };
export const loadProducts = (storeId) => { try { return JSON.parse(localStorage.getItem('tt_products_' + storeId) || 'null'); } catch { return null; } };
