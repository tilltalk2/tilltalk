// TillTalk "read-bill" function: reads a photo of a supplier's bill and
// returns its items, so a purchase can be filled in without typing.
//
// Needs an AI key, kept only inside Supabase:
//   Supabase -> Edge Functions -> Secrets -> add ANTHROPIC_API_KEY
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor
//   -> name it "read-bill" -> paste this file -> Deploy.
//
// POST JSON {store_id, image (base64, no data: prefix), media_type}, with the
// signed-in owner's or manager's token in Authorization.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) return keys.default;
    const v = Object.values(keys).find((x) => typeof x === 'string');
    if (v) return v as string;
  } catch { /* none */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

// Simple per-store limit so a lost phone can't run up the AI bill.
const used = new Map<string, { day: string; n: number }>();
const DAILY = 60;

const PROMPT = `This is a photo of a supplier's bill (purchase invoice) from an Indian shop.
Read it and reply with JSON only, no other text, in exactly this shape:
{"supplier": "", "invoice_no": "", "date": "YYYY-MM-DD or empty", "items": [
  {"name": "", "qty": 0, "cost": 0, "gst_rate": 0, "hsn": "", "batch": "", "expiry": "YYYY-MM-DD or empty"}
]}
Rules: "cost" is the price of ONE unit INCLUDING GST (if the bill shows rate before tax, add the GST).
"gst_rate" is one of 0, 5, 18, 40, 3, 1.5, 0.25 (use the total GST %, e.g. CGST 2.5% + SGST 2.5% = 5).
For expiry written like 08/27 use the last day of that month. Leave fields empty if you can't read them.
Skip totals, discounts and tax summary lines; list only goods.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const ai = Deno.env.get('ANTHROPIC_API_KEY');
    if (!ai) return json({ error: 'Reading bills from photos isn\'t switched on yet. Ask TillTalk to add the AI key.' }, 501);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, serverKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await admin.auth.getUser(token);
    if (!auth?.user) return json({ error: 'Please log in again' }, 401);
    const body = await req.json().catch(() => ({}));
    const { store_id, image, media_type } = body as { store_id?: string; image?: string; media_type?: string };
    if (!store_id || !image) return json({ error: 'Missing photo' }, 400);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(media_type || '')) return json({ error: 'Use a JPG or PNG photo' }, 400);
    if (image.length > 5_500_000) return json({ error: 'The photo is too big. Try again with a smaller photo.' }, 413);
    const { data: m } = await admin.from('members').select('role,active,store:stores(status)').eq('store_id', store_id).eq('user_id', auth.user.id).maybeSingle();
    // deno-lint-ignore no-explicit-any
    if (!m || !m.active || !['owner', 'manager'].includes(m.role) || !['trial', 'active'].includes((m as any).store?.status)) return json({ error: 'Only the owner or a manager can do this' }, 403);
    const { data: allowed } = await admin.rpc('has_addon', { p_store: store_id, p_addon: 'photo_bills' });
    if (allowed === false) return json({ error: 'Reading bills from photos is an add-on. The owner can add it in Settings → Add-ons.' }, 402);
    const day = new Date().toISOString().slice(0, 10);
    const u = used.get(store_id);
    const n = u && u.day === day ? u.n : 0;
    if (n >= DAILY) return json({ error: 'Daily limit of photo bills reached. Please type this one in.' }, 429);
    used.set(store_id, { day, n: n + 1 });

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ai, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('READ_BILL_MODEL') || 'claude-sonnet-5-5',
        max_tokens: 4000,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type, data: image } },
          { type: 'text', text: PROMPT },
        ] }],
      }),
    });
    if (!r.ok) { console.error('AI error', r.status, (await r.text()).slice(0, 500)); return json({ error: 'Couldn\'t read the photo right now. Please try again.' }, 502); }
    const out = await r.json();
    const text: string = (out.content || []).map((c: { text?: string }) => c.text || '').join('');
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    let parsed: { supplier?: string; invoice_no?: string; date?: string; items?: unknown[] } = {};
    try { parsed = JSON.parse(text.slice(s, e + 1)); } catch { return json({ error: 'Couldn\'t read this bill. Try a clearer photo, flat and in good light.' }, 422); }
    const rates = [0, 5, 18, 40, 3, 1.5, 0.25];
    const items = (Array.isArray(parsed.items) ? parsed.items : []).slice(0, 200).map((x) => {
      const i = x as Record<string, unknown>;
      const g = Number(i.gst_rate) || 0;
      return {
        name: String(i.name || '').slice(0, 80), qty: Math.max(0, Number(i.qty) || 0), cost: Math.max(0, Math.round((Number(i.cost) || 0) * 100) / 100),
        gst_rate: rates.includes(g) ? g : 5, hsn: String(i.hsn || '').replace(/\D/g, '').slice(0, 8),
        batch: String(i.batch || '').slice(0, 30), expiry: /^\d{4}-\d{2}-\d{2}$/.test(String(i.expiry || '')) ? String(i.expiry) : '',
      };
    }).filter((i) => i.name && i.qty > 0);
    return json({
      supplier: String(parsed.supplier || '').slice(0, 80), invoice_no: String(parsed.invoice_no || '').slice(0, 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '')) ? parsed.date : '', items,
    });
  } catch (err) {
    console.error('read-bill failed', err);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
