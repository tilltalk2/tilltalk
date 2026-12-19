import { useEffect, useState } from 'react';
import { supabase, friendly } from './supabase.js';
import { toast } from './session.jsx';
import { personalUi, setPersonalUi, setShopUi } from './uimode.js';

const OPTS = [
  ['simple', '🧒', 'Simple', 'Big pictures and words, only the everyday buttons, and a speaker to hear amounts. Good for staff who find reading hard or are new to phones.'],
  ['pro', '📊', 'Professional', 'Everything on one screen: charts, all tools, discounts, split payments and reports.'],
];

export function StylePicker({ store, owner, onSaved }) {
  const shop = store.settings?.ui === 'simple' ? 'simple' : 'pro';
  const [mine, setMine] = useState(personalUi());
  useEffect(() => { const f = () => setMine(personalUi()); window.addEventListener('tt-ui', f); return () => window.removeEventListener('tt-ui', f); }, []);
  async function saveShop(v) {
    const { error } = await supabase.from('stores').update({ settings: { ...(store.settings || {}), ui: v } }).eq('id', store.id);
    if (error) { toast(friendly(error)); return; }
    setShopUi(v); toast('Saved for the whole shop'); onSaved?.();
  }
  return <>
    <p className="small mut" style={{ margin: 0 }}>Simple screens use big pictures and words and show only what's needed every day. Professional screens show everything.</p>
    <section className="card">
      <h3>My screens</h3>
      <span className="small mut">Just for you. It follows your login to other phones.</span>
      <div className="stylepick" role="radiogroup" aria-label="My screens">
        <button type="button" role="radio" aria-checked={!mine} className={'lookpick' + (!mine ? ' on' : '')} onClick={() => setPersonalUi('')}>
          <span className="sw" aria-hidden="true">🏪</span>Same as shop<span className="small mut">({shop === 'simple' ? 'Simple' : 'Professional'})</span>
        </button>
        {OPTS.map(([id, ic, label]) => (
          <button key={id} type="button" role="radio" aria-checked={mine === id} className={'lookpick' + (mine === id ? ' on' : '')} onClick={() => setPersonalUi(id)}>
            <span className="sw" aria-hidden="true">{ic}</span>{label}
          </button>
        ))}
      </div>
    </section>
    <section className="card">
      <h3>Shop default</h3>
      <span className="small mut">{owner ? 'What everyone in the shop sees, unless they pick their own above.' : 'Only the shop owner can change this.'}</span>
      <div style={{ display: 'grid', gap: 8 }} role="radiogroup" aria-label="Shop default screens">
        {OPTS.map(([id, ic, label, about]) => (
          <button key={id} type="button" role="radio" aria-checked={shop === id} disabled={!owner} className={'stylecard' + (shop === id ? ' on' : '')} onClick={() => saveShop(id)}>
            <span className="si" aria-hidden="true">{ic}</span><span><b>{label}</b><span className="small mut">{about}</span></span>
          </button>
        ))}
      </div>
    </section>
  </>;
}
