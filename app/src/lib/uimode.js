// "Simple" or "Professional" screens. The shop owner picks the shop's default;
// each person can choose their own, which follows their login.
import { supabase } from './supabase.js';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

let shopMode = 'pro';
export const personalUi = () => get('tt_ui') || '';            // '' = same as the shop
export const uiMode = () => personalUi() || shopMode;
export const isSimple = () => uiMode() === 'simple';
function apply() {
  document.documentElement.classList.toggle('simple', isSimple());
  window.dispatchEvent(new Event('tt-ui'));
}
export function setShopUi(mode) { shopMode = mode === 'simple' ? 'simple' : 'pro'; put('tt_shop_ui', shopMode); apply(); }
export async function setPersonalUi(mode) {
  const t = Date.now();
  put('tt_ui', mode || null); put('tt_ui_t', String(t)); apply();
  const { data } = await supabase.auth.getSession();
  if (data.session) await supabase.auth.updateUser({ data: { ui: mode || '', ui_t: t } });
}
// The newer choice wins: this phone's, or the one saved with the login on another phone.
export function uiFromUser(user) {
  const md = user?.user_metadata || {};
  const mine = +(get('tt_ui_t') || 0), theirs = +(md.ui_t || 0);
  if (md.ui === undefined || mine >= theirs) return;
  if ((md.ui || '') !== personalUi()) { put('tt_ui', md.ui || null); put('tt_ui_t', String(theirs)); apply(); }
}

// Read numbers and words aloud in the app's language, for people who find reading hard.
const VOICE = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', gu: 'gu-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN' };
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export function speak(text, lang = 'en') {
  if (!canSpeak()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text));
  u.lang = VOICE[lang] || 'en-IN';
  const v = window.speechSynthesis.getVoices().find((x) => x.lang === u.lang) || window.speechSynthesis.getVoices().find((x) => x.lang?.startsWith(u.lang.slice(0, 2)));
  if (v) u.voice = v;
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
}
// "₹1,250" read as "1250 rupees" in the person's language.
const RUPEES = { en: 'rupees', hi: 'रुपये', mr: 'रुपये', gu: 'રૂપિયા', bn: 'টাকা', ta: 'ரூபாய்', te: 'రూపాయలు', kn: 'ರೂಪಾಯಿ' };
export const sayAmount = (n, lang = 'en') => speak(`${Math.round(+n || 0)} ${RUPEES[lang] || 'rupees'}`, lang);
