import { useEffect, useState } from 'react';
import { THEMES, BGS, themeChoice, setTheme, saveShopBg, shrinkPhoto, bgCss } from './look.js';
import { supabase, friendly } from './supabase.js';
import { toast } from './session.jsx';

function useTheme() {
  const [t, setT] = useState(themeChoice());
  useEffect(() => { const f = () => setT(themeChoice()); window.addEventListener('tt-look', f); return () => window.removeEventListener('tt-look', f); }, []);
  return t;
}

// One-tap switch between dark and light, for the top bar.
export function ThemeButton() {
  const t = useTheme();
  const light = document.documentElement.dataset.theme === 'light';
  return (
    <button type="button" className="icon" aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'} title={light ? 'Dark theme' : 'Light theme'}
      onClick={() => setTheme(light ? 'dark' : 'light')} data-t={t}>
      <span aria-hidden="true" style={{ fontSize: 19 }}>{light ? '🌙' : '☀️'}</span>
    </button>
  );
}

export function ThemePicker() {
  const t = useTheme();
  return (
    <section className="card">
      <h3>Theme</h3>
      <span className="small mut">Just for you: everyone in the shop picks their own. It follows your login to other phones.</span>
      <div className="looks3" role="radiogroup" aria-label="Theme">
        {THEMES.map(([id, ic, label]) => (
          <button key={id} type="button" role="radio" aria-checked={t === id} className={'lookpick' + (t === id ? ' on' : '')} onClick={() => setTheme(id)}>
            <span className={'sw ' + id} aria-hidden="true">{ic}</span>{label}
          </button>
        ))}
      </div>
    </section>
  );
}

export function BackgroundPicker({ store, owner }) {
  const [bg, setBg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.from('store_look').select('bg').eq('store_id', store.id).maybeSingle().then(({ data }) => setBg(data?.bg || 'tilltalk')); }, [store.id]);
  async function pick(v) {
    if (!owner || busy) return;
    setBusy(true);
    const err = await saveShopBg(store.id, v);
    setBusy(false);
    if (err) toast(err.code === 'PGRST205' || /store_look/.test(err.message || '') ? 'Backgrounds aren\'t set up yet: run database script 14 in Supabase.' : friendly(err)); else { setBg(v); toast('Background changed'); }
  }
  async function upload(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { await pick(await shrinkPhoto(f)); } catch (x) { toast(x.message); }
  }
  if (!bg) return null;
  const own = bg.startsWith('data:image/');
  const sw = (v) => { const c = bgCss(v); return { backgroundImage: c.img, backgroundSize: c.size === 'cover' ? 'cover' : '60px', backgroundRepeat: c.repeat, backgroundPosition: 'center' }; };
  return (
    <section className="card">
      <h3>Shop background</h3>
      <span className="small mut">{owner ? 'Shows behind every screen for you and your staff, and on the login screen of your shop\'s phones.' : 'Only the shop owner can change the background.'}</span>
      <div className="bgs" role="radiogroup" aria-label="Shop background">
        {BGS.map((b) => (
          <button key={b.id} type="button" role="radio" aria-checked={bg === b.id} disabled={!owner || busy} className={'bgpick' + (bg === b.id ? ' on' : '')} onClick={() => pick(b.id)}>
            <span className={'bgsw' + (b.id === 'plain' ? ' plain' : '')} style={sw(b.id)} aria-hidden="true" />{b.label}{b.id === 'tilltalk' ? ' (default)' : ''}
          </button>
        ))}
        {own && (
          <button type="button" role="radio" aria-checked="true" className="bgpick on" disabled>
            <span className="bgsw" style={sw(bg)} aria-hidden="true" />Your photo
          </button>
        )}
      </div>
      {owner && (
        <label className="btn ghost" style={{ cursor: 'pointer' }}>
          {busy ? 'Saving…' : own ? 'Change your photo' : 'Use your own photo'}
          <input type="file" accept="image/*" onChange={upload} style={{ display: 'none' }} disabled={busy} />
        </label>
      )}
      {owner && <span className="small mut">A photo of your shop front or products works well. It is dimmed behind the screens so text stays easy to read.</span>}
    </section>
  );
}
