import { Logo, AppIcon, useBrandSite } from '../lib/brand.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { inr } from '../lib/format.js';
import { LANGS, getLang, setLang } from '../lib/i18n.js';
import { siteText } from '../lib/site_text.js';
import { SUPPORT_EMAIL } from './Legal.jsx';

// Used until database script 15 is run; after that the admin sets it in Admin → Website.
const DEFAULT_WA = '919698899996';
const FEATURES = [['🧾', 'f1'], ['💸', 'f2'], ['🔁', 'f3'], ['🎯', 'f4'], ['🎁', 'f5'], ['📦', 'f6'], ['👥', 'f7'], ['🌐', 'f8']];
const TRADES = [['kirana', '🛒'], ['clothes', '👗'], ['medical', '💊'], ['salon', '💇'], ['food', '🍽️'], ['mobile', '📱'], ['gold', '💍'], ['tailor', '🧵']];
const SHOTS = [['home', 'sh_home'], ['newbill_top', 'sh_bill'], ['whatsapp', 'sh_wa'], ['reminders', 'sh_rem'], ['upi_qr', 'sh_upi'], ['gst', 'sh_gst']];
const TRUST = [['🧾', 't_gst'], ['⚡', 't_upi'], ['🗣️', 't_lang'], ['📶', 't_off'], ['🇮🇳', 't_india'], ['💳', 't_card']];

// tilltalk.in: the public front page for visitors who aren't logged in.
export default function Landing() {
  useBrandSite();
  const t = siteText();
  const [plans, setPlans] = useState([]);
  const [addons, setAddons] = useState([]);
  const [site, setSite] = useState({ whatsapp: null, stories: [], free_days: 7 });
  useEffect(() => {
    document.title = 'TillTalk: billing that brings your customers back';
    supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans(data || []));
    supabase.from('addons').select('*').order('sort').then(({ data }) => setAddons((data || []).filter((a) => +a.price > 0)));
    supabase.rpc('site_info').then(({ data, error }) => error ? setSite({ whatsapp: DEFAULT_WA, stories: [], free_days: 7 }) : data && setSite({ free_days: data.free_days || 7, whatsapp: data.whatsapp, stories: Array.isArray(data.stories) ? data.stories.filter((s) => s && s.quote && !s.hidden) : [] }));
    return () => { document.title = 'TillTalk'; };
  }, []);
  const inc = (id) => plans.filter((p) => (p.addons || []).includes(id)).map((p) => p.name);
  const growth = plans.find((p) => p.id === 'growth');
  const wa = site.whatsapp ? `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(t('wa_msg'))}` : null;

  return (
    <div className="site">
      <header className="lhead">
        <Link to="/" className="brand" aria-label="TillTalk home"><Logo h={40} /></Link>
        <nav>
          <a href="#features">{t('nav_features')}</a><a href="#pricing">{t('nav_pricing')}</a><a href="#faq">{t('nav_faq')}</a><Link to="/help">{t('nav_help')}</Link>
          <select className="langpick" value={getLang()} onChange={(e) => setLang(e.target.value)} aria-label={t('lang')}>
            {LANGS.map(([id, name]) => <option key={id} value={id}>{name.split(' (')[0]}</option>)}
          </select>
          <Link className="chip" to="/login">{t('login')}</Link>
        </nav>
      </header>

      <section className="hero2">
        <div>
          <p className="eyebrow2">{t('eyebrow')}</p>
          <h1>{t('h1')}</h1>
          <p className="lead2">{t('lead')}</p>
          <div className="row" style={{ maxWidth: 440 }}>
            <Link className="btn" to="/register">{t('start')}</Link>
            <Link className="btn ghost" to="/login">{t('login')}</Link>
          </div>
          <p className="small mut">{t('note')}</p>
        </div>
        <WaDemo t={t} />
      </section>

      <div className="trust" role="list">
        {TRUST.map(([ic, k]) => <span role="listitem" key={k}><span aria-hidden="true">{ic}</span>{t(k)}</span>)}
      </div>

      <section className="block">
        <h2>{t('b_title')}</h2>
        <div className="ba">
          <div className="card ba-before">
            <BeforeArt />
            <h3>{t('b_before')}</h3>
            <ul className="xlist">{['b1', 'b2', 'b3', 'b4'].map((k) => <li key={k}>{t(k)}</li>)}</ul>
          </div>
          <div className="card ba-after">
            <AfterArt />
            <h3>{t('b_after')}</h3>
            <ul className="vlist">{['a1', 'a2', 'a3', 'a4'].map((k) => <li key={k}>{t(k)}</li>)}</ul>
          </div>
        </div>
      </section>

      <section id="features" className="block">
        <h2>{t('f_title')}</h2>
        <div className="fgrid">
          {FEATURES.map(([ic, k]) => <div className="card feat" key={k}><span className="fic" aria-hidden="true">{ic}</span><h3>{t(k + 'h')}</h3><p className="mut" style={{ margin: 0 }}>{t(k + 'p')}</p></div>)}
        </div>
      </section>

      <TradePicker t={t} />

      <Calculator t={t} price={growth ? +growth.price : 0} />

      <section className="block">
        <h2>{t('sh_title')}</h2>
        <div className="shots">{SHOTS.map(([f, k]) => <figure key={f}><img className="shot" src={`/shots/${f}.webp`} alt={t(k)} loading="lazy" width="360" height="779" /><figcaption className="small mut">{t(k)}</figcaption></figure>)}</div>
      </section>

      {site.stories.length > 0 && (
        <section className="block">
          <h2>{t('s_title')}</h2>
          <div className="stories">
            {site.stories.map((s, i) => (
              <figure className="card story" key={i}>
                <blockquote>“{s.quote}”</blockquote>
                <figcaption><span className="sav" aria-hidden="true">{(s.name || s.shop || '?').slice(0, 1).toUpperCase()}</span><span><b>{s.name}</b><span className="small mut">{[s.shop, s.city].filter(Boolean).join(', ')}</span></span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section id="pricing" className="block">
        <h2>{t('p_title')}</h2>
        <p className="mut">{t('p_sub')}</p>
        <div className="pgrid">
          {plans.map((p) => (
            <div className={'card' + (p.id === 'growth' ? ' best' : '')} key={p.id}>
              {p.id === 'growth' && <span className="tag ok" style={{ justifySelf: 'start' }}>{t('p_pop')}</span>}
              <h3 style={{ fontSize: 22 }}>{p.name}</h3>
              <b style={{ fontSize: 30 }}>{inr(+p.price || 0)}<span className="small mut"> {t('p_month')}</span></b>
              {+p.price > 0 && <span className="small" style={{ color: 'var(--good)' }}>{t('p_year', inr(p.price * 10))}</span>}
              <ul className="ticks">
                {!+p.price && <li><b>{t('p_freedays', site.free_days)}</b></li>}
                <li>{p.max_customers ? t('p_cust', p.max_customers.toLocaleString('en-IN')) : t('p_custu')}</li>
                <li>{!+p.price && p.max_bills ? t('p_billst', p.max_bills) : p.max_bills ? t('p_bills', p.max_bills) : t('p_billsu')}</li>
                {!+p.price && <li>{t('p_wa', (p.util_msgs || 0) + (p.mkt_msgs || 0))}</li>}
                <li>{p.max_staff ? t('p_staff', p.max_staff) : t('p_owner')}</li>
                {p.auto_reminders && <li>{t('p_rem')}</li>}
                {p.offers && <li>{t('p_off')}</li>}
                {(p.addons || []).length > 0 && <li>{(p.addons || []).length === addons.length && addons.length ? t('p_alladd') : t('p_add', p.addons.length)}</li>}
              </ul>
              <Link className={'btn' + (p.id === 'growth' ? '' : ' ghost')} to="/register">{t('start')}</Link>
            </div>
          ))}
        </div>
        {addons.length > 0 && <>
          <h3 style={{ marginTop: 24 }}>{t('p_addons')}</h3>
          <div className="list">
            {addons.map((a) => <div className="item" key={a.id} style={{ cursor: 'default' }}><div className="grow">{a.name}<div className="small mut">{a.description}{inc(a.id).length ? ` · ${t('p_incl')} ${inc(a.id).join(', ')}` : ''}</div></div><b>{inr(a.price)}{t('p_month')}</b></div>)}
          </div>
        </>}
      </section>

      <section id="faq" className="block">
        <h2>{t('q_title')}</h2>
        <div className="faq">
          {[1, 2, 3, 4, 5, 6].map((n) => <details key={n} className="card"><summary>{t('q' + n)}</summary><p className="mut" style={{ margin: 0 }}>{t(`a${n}q`)}</p></details>)}
        </div>
      </section>

      <section className="block cta">
        <h2>{t('cta_title')}</h2>
        <ol className="steps2"><li>{t('cta1')}</li><li>{t('cta2')}</li><li>{t('cta3')}</li></ol>
        <Link className="btn" to="/register">{t('start')}</Link>
      </section>

      <footer className="foot">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><AppIcon size={22} />© {new Date().getFullYear()} TillTalk</span>
        <Link to="/privacy">{t('privacy')}</Link><Link to="/terms">{t('terms')}</Link><Link to="/help">{t('nav_help')}</Link>
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </footer>

      {wa && (
        <a className="wafloat" href={wa} target="_blank" rel="noopener" aria-label={t('wa')}>
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path fill="#fff" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-3.9-.5-5.6-1.5l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5 1-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.7 6.4 6.4 0 0 0 1.3 3.4 14.7 14.7 0 0 0 5.7 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c0-.2-.3-.3-.6-.4z" /></svg>
          <span className="walabel">{t('wa')}</span>
        </a>
      )}
    </div>
  );
}

// A phone that makes a bill, sends it on WhatsApp and gets paid, on a loop.
function WaDemo({ t }) {
  const items = [[t('d_i1'), 1450], [t('d_i2'), 650], [t('d_i3'), 250]];
  return (
    <div className="wademo" aria-label={`${t('d_send')}: ${t('d_from')}, ${inr(2350)}. ${t('d_paid')}`} role="img">
      <div className="wd-phone">
        <div className="wd-scene wd-a">
          <div className="wd-bar">{t('d_bill')} #214</div>
          <div className="wd-body">
            {items.map(([n, p], i) => <div className="wd-row" key={n} style={{ animationDelay: `${0.4 + i * 0.6}s` }}><span>{n}</span><b>{inr(p)}</b></div>)}
            <div className="wd-row wd-total" style={{ animationDelay: '2.2s' }}><span>{t('d_total')}</span><b>{inr(2350)}</b></div>
            <div className="wd-send">{t('d_send')}</div>
          </div>
        </div>
        <div className="wd-scene wd-b">
          <div className="wd-bar wd-green"><span className="wd-av">SL</span>Sri Lakshmi Textiles</div>
          <div className="wd-chat">
            <div className="wd-msg wd-in">
              <b>{t('d_from')}</b>
              <span>{t('d_bill')} #214 · {inr(2350)}</span>
              <span className="wd-pay">{t('d_pay')}</span>
            </div>
            <div className="wd-msg wd-out">✅ {t('d_paid')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TradePicker({ t }) {
  const [sel, setSel] = useState('kirana');
  return (
    <section className="block">
      <h2>{t('tr_title')}</h2>
      <p className="mut" style={{ margin: 0 }}>{t('tr_sub')}</p>
      <div className="trades" role="tablist" aria-label={t('tr_title')}>
        {TRADES.map(([id, ic]) => (
          <button key={id} role="tab" aria-selected={sel === id} className={'trade' + (sel === id ? ' on' : '')} onClick={() => setSel(id)}>
            <span aria-hidden="true">{ic}</span>{t('tr_' + id)}
          </button>
        ))}
      </div>
      <div className="card tradebox" role="tabpanel">
        <h3><span aria-hidden="true">{TRADES.find((x) => x[0] === sel)[1]} </span>{t('tr_' + sel)}</h3>
        <ul className="vlist">{[1, 2, 3].map((n) => <li key={n}>{t(`tr_${sel}${n}`)}</li>)}</ul>
        <Link className="btn" to="/register" style={{ justifySelf: 'start' }}>{t('start')}</Link>
      </div>
    </section>
  );
}

function Calculator({ t, price }) {
  const [c, setC] = useState(40);
  const [b, setB] = useState(300);
  const [l, setL] = useState(5);
  const extra = Math.round((+c || 0) * 26 * (+b || 0) * (l / 100));
  const times = price ? Math.floor(extra / price) : 0;
  return (
    <section className="block">
      <div className="card calc">
        <h2>{t('c_title')}</h2>
        <div className="calc-in">
          <label>{t('c_cust')}<input type="number" min="1" max="5000" inputMode="numeric" value={c} onChange={(e) => setC(e.target.value)} /></label>
          <label>{t('c_bill')}<input type="number" min="1" max="100000" inputMode="numeric" value={b} onChange={(e) => setB(e.target.value)} /></label>
          <label>{t('c_lift')}: <b style={{ color: 'var(--ink)' }}>{l}%</b><input type="range" min="1" max="20" value={l} onChange={(e) => setL(+e.target.value)} /></label>
        </div>
        <div className="calc-out" aria-live="polite">
          <span className="mut">{t('c_extra')}</span>
          <b>{inr(extra)}</b>
          {times >= 2 && <span style={{ color: 'var(--good)' }}>{t('c_times', times)}</span>}
        </div>
        <p className="small mut" style={{ margin: 0 }}>{t('c_note')}</p>
      </div>
    </section>
  );
}

const BeforeArt = () => (
  <svg viewBox="0 0 160 100" className="baart" aria-hidden="true">
    <rect x="30" y="10" width="100" height="80" rx="6" fill="#f3e9d2" stroke="#b8a27a" strokeWidth="2" transform="rotate(-4 80 50)" />
    <g stroke="#8a7658" strokeWidth="2" strokeLinecap="round" fill="none" transform="rotate(-4 80 50)">
      <path d="M44 28h50M44 40h62M44 52h40M44 64h56" /><path d="M100 50c4-6 10 6 14 0" />
    </g>
    <path d="M112 60l10 14" stroke="#c44" strokeWidth="3" strokeLinecap="round" /><circle cx="122" cy="78" r="8" fill="none" stroke="#c44" strokeWidth="2" />
    <text x="40" y="84" fontSize="12" fill="#8a7658">?? ₹</text>
  </svg>
);
const AfterArt = () => (
  <svg viewBox="0 0 160 100" className="baart" aria-hidden="true">
    <rect x="55" y="4" width="50" height="92" rx="9" fill="#0F1B2D" stroke="#F7F5F0" strokeWidth="2" />
    <rect x="61" y="14" width="38" height="20" rx="4" fill="#E8481F" />
    <rect x="61" y="40" width="38" height="6" rx="3" fill="#F7F5F0" opacity=".7" /><rect x="61" y="51" width="28" height="6" rx="3" fill="#F7F5F0" opacity=".5" />
    <rect x="61" y="66" width="38" height="12" rx="6" fill="#25D366" />
    <circle cx="122" cy="26" r="14" fill="#25D366" /><path d="M115 26l5 5 9-10" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
