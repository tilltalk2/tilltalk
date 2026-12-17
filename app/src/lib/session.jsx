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
    const [{ data: mem }, { data: admin }] = await Promise.all([
      supabase.from('members').select('role,name,active,store:stores(*)').eq('user_id', user.id),
      supabase.rpc('is_admin'),
    ]);
    const m = (mem || []).find((x) => x.store && x.active) || null;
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
    setState({ loading: false, user, store: m?.store || null, role: m?.role || null, me: m ? { name: m.name } : null, isAdmin: !!admin, locked, plan });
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
