// Light / dark theme (each person's own choice) and the shop's background picture.
import { supabase } from './supabase.js';

export const THEMES = [['dark', '🌙', 'Dark'], ['light', '☀️', 'Light'], ['auto', '📱', 'Same as phone']];
export const BGS = [
  { id: 'tilltalk', label: 'TillTalk' },
  { id: 'sunrise', label: 'Sunrise' },
  { id: 'leaves', label: 'Leaves' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'rangoli', label: 'Rangoli', tile: true },
  { id: 'plain', label: 'Plain' },
];

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

export const themeChoice = () => get('tt_theme') || 'dark';
export function applyTheme(choice = themeChoice()) {
  const t = choice === 'auto' ? (mq?.matches ? 'light' : 'dark') : choice;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#faf6f8' : '#1a0f1f');
}
mq?.addEventListener?.('change', () => themeChoice() === 'auto' && applyTheme());

// Saves on this phone straight away, and with the person's login so it follows them.
export async function setTheme(choice) {
  put('tt_theme', choice); applyTheme(choice);
  window.dispatchEvent(new Event('tt-look'));
  const { data } = await supabase.auth.getSession();
  if (data.session) await supabase.auth.updateUser({ data: { theme: choice } });
  else put('tt_theme_push', '1'); // picked on the login screen: save it with the login once signed in
}
// Called after login: the theme saved with the login wins over this phone's.
let pushing = null;
export function themeFromUser(user) {
  if (get('tt_theme_push')) {
    if (!pushing) pushing = supabase.auth.updateUser({ data: { theme: themeChoice() } }).then(() => put('tt_theme_push', null)).finally(() => { pushing = null; });
    return;
  }
  const t = user?.user_metadata?.theme;
  if (t && t !== themeChoice()) { put('tt_theme', t); applyTheme(t); window.dispatchEvent(new Event('tt-look')); }
}

export function bgCss(bg) {
  if (!bg || bg === 'plain') return { img: 'none', size: 'cover', repeat: 'no-repeat' };
  if (bg.startsWith('data:image/')) return { img: `url("${bg}")`, size: 'cover', repeat: 'no-repeat' };
  const p = BGS.find((b) => b.id === bg) || BGS[0];
  return { img: `url("/bg/${p.id}.svg")`, size: p.tile ? '220px' : 'cover', repeat: p.tile ? 'repeat' : 'no-repeat' };
}
// The last shop's background stays on this phone, so the login screen shows it too.
export function applyBg(bg = get('tt_bg') || 'tilltalk') {
  const c = bgCss(bg), r = document.documentElement.style;
  r.setProperty('--bgimg', c.img); r.setProperty('--bgsize', c.size); r.setProperty('--bgrep', c.repeat);
}
export function rememberBg(bg) { put('tt_bg', bg || 'tilltalk'); applyBg(bg || 'tilltalk'); }

export async function loadShopBg(storeId) {
  const { data } = await supabase.from('store_look').select('bg').eq('store_id', storeId).maybeSingle();
  rememberBg(data?.bg || 'tilltalk');
}
export async function saveShopBg(storeId, bg) {
  const { error } = await supabase.from('store_look').upsert({ store_id: storeId, bg, updated_at: new Date().toISOString() });
  if (!error) rememberBg(bg);
  return error;
}

// Shrinks a photo so it loads fast on shop phones (longest side 1280px, JPEG).
export function shrinkPhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      let max = 1280, q = 0.72, out;
      do {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q); max *= 0.8; q = Math.max(0.5, q - 0.06);
      } while (out.length > 400000 && max > 400);
      URL.revokeObjectURL(url); res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file isn\'t a picture')); };
    img.src = url;
  });
}
