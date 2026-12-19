import { setShopUi, uiFromUser } from './uimode.js';
import { themeFromUser, loadShopBg } from './look.js';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase.js';

const Ctx = createContext(null);
export const useSession = () => useContext(Ctx);

// Loads who is signed in, which store they belong to, their role,
// and whether they are a TillTalk admin.
export function SessionProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, store: null, role: null, me: null, isAdmin: false, locked: null });

  const load = useCallback(async (user) => {
    if (!user) { setState({ loading: false, user: null, store: null, role: null, me: null, isAdmin: false, locked: null }); return; }
    const [{ data: mem, error: memErr }, { data: admin }] = await Promise.all([
      supabase.from('members').select('role,name,active,store:stores(*)').eq('user_id', user.id),
      supabase.rpc('is_admin'),
    ]);
    // No connection: start with what this phone saw last time.
    if (memErr) {
      let cached = null; try { cached = JSON.parse(localStorage.getItem('tt_sess_' + user.id) || 'null'); } catch { /* none */ }
      if (cached) { setState({ ...cached, loading: false, user, offline: true }); return; }
    }
    // Several stores (branches): use the one picked last on this phone.
    let saved = null; try { saved = localStorage.getItem('tt_store'); } catch { /* private mode */ }
    const usable = (mem || []).filter((x) => x.store && x.active);
    const m = usable.find((x) => x.store.id === saved) || usable[0] || null;
    const stores = usable.map((x) => ({ id: x.store.id, name: x.store.name, city: x.store.city, role: x.role }));
    // A membership whose store can't be read: the store is waiting for
    // approval, suspended, or this login has been switched off.
    let locked = null;
    if (!m && (mem || []).length > 0) {
      const { data: ms } = await supabase.rpc('my_stores');
      const x = (ms || [])[0];
      locked = x ? { name: x.store_name, why: !x.login_active ? 'blocked' : x.status === 'pending' ? 'pending' : 'suspended' } : { why: 'suspended' };
    }
    let plan = null;
    if (m?.store) ({ data: plan } = await supabase.from('plans').select('*').eq('id', m.store.plan_id).maybeSingle());
    themeFromUser(user);
    uiFromUser(user);
    if (m?.store) setShopUi(m.store.settings?.ui);
    supabase.auth.getUser().then(({ data }) => { if (data?.user) { themeFromUser(data.user); uiFromUser(data.user); } }).catch(() => {});
    if (m?.store) loadShopBg(m.store.id).catch(() => {});
    const next = { loading: false, user, store: m?.store || null, role: m?.role || null, me: m ? { name: m.name } : null, isAdmin: !!admin, locked, plan, stores };
    if (next.store) try { localStorage.setItem('tt_sess_' + user.id, JSON.stringify({ ...next, user: undefined })); } catch { /* full */ }
    setState(next);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session?.user || null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => load(s?.user || null));
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    await load(data.user || null);
  }, [load]);

  const value = {
    ...state,
    refresh,
    switchStore: async (id) => { try { localStorage.setItem('tt_store', id); } catch { /* ignore */ } await refresh(); },
    can: (what) => state.role === 'owner' || (state.role === 'manager' && !['staff', 'plan'].includes(what)),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Small toast helper
let toastFn = () => {};
export const toast = (m) => toastFn(m);
export function ToastHost() {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let t;
    toastFn = (m) => { setMsg(m); clearTimeout(t); t = setTimeout(() => setMsg(''), 2600); };
  }, []);
  return <div className={'toast' + (msg ? ' on' : '')} role="status">{msg}</div>;
}

// Log out and forget what this phone kept for offline use (shop details,
// products). Bills still waiting to be sent are kept, or they'd be lost.
export async function logOut() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('tt_sess_') || k.startsWith('tt_products_') || k === 'tt_store') localStorage.removeItem(k);
  } catch { /* ignore */ }
  await supabase.auth.signOut();
}
