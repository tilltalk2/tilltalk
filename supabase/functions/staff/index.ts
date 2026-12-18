// TillTalk "staff" function: creates and manages staff logins.
// Runs inside Supabase, where the secret key lives, so the app on a phone
// never needs it. Deploy: Supabase -> Edge Functions -> Deploy a new
// function -> Via Editor -> name it "staff" -> paste this file -> Deploy.
//
// Actions (POST JSON, signed-in user's token in Authorization):
//   add                {store_id, name, phone, role, password, email}  owner only
//   reset              {store_id, user_id}  -> {password}               owner only
//   remove             {store_id, user_id}                              owner only
//   admin_reset_owner  {store_id}           -> {password}               TillTalk admin only
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Server keys Supabase gives every function: the new secret keys
// (SUPABASE_SECRET_KEYS, a JSON dictionary) and the legacy service_role key.
function candidateKeys(): string[] {
  const out: string[] = [];
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) out.push(keys.default);
    for (const v of Object.values(keys)) if (typeof v === 'string' && !out.includes(v)) out.push(v);
  } catch { /* none */ }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy && !out.includes(legacy)) out.push(legacy);
  return out;
}
const URL_ = Deno.env.get('SUPABASE_URL')!;
const mk = (key: string) => createClient(URL_, key, { auth: { persistSession: false, autoRefreshToken: false } });

// Use the first key that really has server access (it can read the members table).
let adminClient: ReturnType<typeof mk> | null = null;
let keyReport: { source: string; ok: boolean; error?: string }[] = [];
async function getAdmin() {
  if (adminClient) return adminClient;
  keyReport = [];
  const keys = candidateKeys();
  for (const [i, key] of keys.entries()) {
    const c = mk(key);
    const { error } = await c.from('members').select('user_id', { head: true, count: 'exact' }).limit(1);
    keyReport.push({ source: key.startsWith('sb_secret_') ? `secret key #${i + 1}` : 'legacy service_role key', ok: !error, error: error?.message });
    if (!error) { adminClient = c; return c; }
  }
  console.error('No working server key', JSON.stringify(keyReport), keys.length);   // details stay in the function's logs
  throw new Error('Server setup problem. Please contact TillTalk support.');
}

// 8-character temporary password without look-alike characters.
function tempPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const a = new Uint32Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => chars[n % chars.length]).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  try {
    const admin = await getAdmin();
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await admin.auth.getUser(token);
    const user = auth?.user;
    if (authErr || !user) return json({ error: 'Please log in again.' }, 401);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const storeId = String(body.store_id || '');

    // --- TillTalk admin: reset a store owner's password -------------------
    if (action === 'admin_reset_owner') {
      const { data: isAdmin } = await admin.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle();
      if (!isAdmin) return json({ error: 'Admins only.' }, 403);
      const { data: owner } = await admin.from('members').select('user_id').eq('store_id', storeId).eq('role', 'owner').maybeSingle();
      if (!owner) return json({ error: 'Store owner not found.' }, 404);
      const password = tempPassword();
      const { error } = await admin.auth.admin.updateUserById(owner.user_id, { password });
      if (error) throw error;
      return json({ password });
    }

    // --- Store owner actions ----------------------------------------------
    const { data: me, error: meErr } = await admin.from('members').select('role,active').eq('store_id', storeId).eq('user_id', user.id).maybeSingle();
    if (meErr) throw meErr;
    // stores links to plans twice (plan_id and requested_plan_id), so name the link.
    const { data: store, error: stErr } = await admin.from('stores').select('id,status,plan:plans!stores_plan_id_fkey(max_staff)').eq('id', storeId).maybeSingle();
    if (stErr) throw stErr;
    if (!store || !me || me.role !== 'owner' || !me.active) return json({ error: 'Only the store owner can manage staff logins.' }, 403);
    if (store.status === 'pending' || store.status === 'suspended') return json({ error: 'This store isn\'t active, so staff can\'t be added.' }, 403);

    if (action === 'add') {
      const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
      const name = String(body.name || '').trim().slice(0, 60);
      const role = body.role === 'manager' ? 'manager' : 'cashier';
      const password = String(body.password || '');
      // Build the staff login address from the owner's own login (local+phone@domain),
      // never from what the browser sends.
      const m = /^([^@+]+)\+\d{10}@([^@]+)$/.exec(user.email || '');
      if (!m) return json({ error: 'Your login address isn\'t a TillTalk mobile login.' }, 400);
      const email = `${m[1]}+${phone}@${m[2]}`;
      if (phone.length !== 10) return json({ error: 'Enter a 10-digit mobile number.' }, 400);
      if (!name) return json({ error: 'Enter the staff member\'s name.' }, 400);
      if (password.length < 6) return json({ error: 'Use a password of at least 6 characters.' }, 400);

      const max = (store.plan as { max_staff?: number } | null)?.max_staff ?? 0;
      const { count } = await admin.from('members').select('*', { count: 'exact', head: true }).eq('store_id', storeId).neq('role', 'owner');
      if ((count ?? 0) >= max) {
        return json({ error: max ? `Your plan allows ${max} staff login${max > 1 ? 's' : ''}. Upgrade your plan for more.` : 'Your plan doesn\'t include staff logins. Upgrade your plan to add staff.' }, 403);
      }
      const [{ data: s2 }, { data: m2 }] = await Promise.all([
        admin.from('stores').select('id').eq('phone', phone).limit(1),
        admin.from('members').select('user_id').eq('phone', phone).limit(1),
      ]);
      if ((s2 && s2.length) || (m2 && m2.length)) return json({ error: 'This mobile number already has a TillTalk login.' }, 409);

      const { data: created, error: ce } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (ce || !created?.user) return json({ error: /registered|exists/i.test(ce?.message || '') ? 'This mobile number already has a TillTalk login.' : (ce?.message || 'Could not create the login.') }, 400);
      const { error: ie } = await admin.from('members').insert({ store_id: storeId, user_id: created.user.id, role, name, phone });
      if (ie) { await admin.auth.admin.deleteUser(created.user.id); throw ie; }
      return json({ ok: true });
    }

    if (action === 'reset' || action === 'remove') {
      const { data: target } = await admin.from('members').select('user_id,role').eq('store_id', storeId).eq('user_id', String(body.user_id || '')).maybeSingle();
      if (!target || target.role === 'owner') return json({ error: 'Staff login not found.' }, 404);
      if (action === 'reset') {
        const password = tempPassword();
        const { error } = await admin.auth.admin.updateUserById(target.user_id, { password });
        if (error) throw error;
        return json({ password });
      }
      const { error: de } = await admin.from('members').delete().eq('store_id', storeId).eq('user_id', target.user_id);
      if (de) throw de;
      const { count: left } = await admin.from('members').select('*', { count: 'exact', head: true }).eq('user_id', target.user_id);
      if (!left) await admin.auth.admin.deleteUser(target.user_id);
      return json({ ok: true });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error(e);
    const detail = (e && typeof e === 'object' && 'message' in e) ? String((e as { message: unknown }).message) : String(e);
    void detail;   // kept in the function's logs only
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
