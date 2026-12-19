import { Logo, AppIcon, PoweredBy } from '../lib/brand.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { inr } from '../lib/format.js';
import { SUPPORT_EMAIL } from './Legal.jsx';

const FEATURES = [
  ['GST bills in seconds', 'Tap items or scan barcodes one after another. Split cash and UPI, hold a bill, sell by weight, print or send on WhatsApp.'],
  ['Get paid by UPI', 'A QR for the exact amount on every bill, and a pay link in every udhaar reminder. Match UPI bills with your bank statement.'],
  ['Customers come back', 'A ready list every morning: thank-you, birthday, “we miss you”, review requests and payment reminders.'],
  ['Offers that work', 'Send an offer to regulars, big spenders or birthday-month customers, and see how many bills it brought.'],
  ['Loyalty, vouchers, wallet', 'Points on every bill, referral codes, gift vouchers, advance money and memberships.'],
  ['Stock, GST and profit', 'Stock that updates itself, reorder on WhatsApp, GSTR-1 files, Tally export, and monthly profit and loss.'],
  ['Staff under control', 'A login for each person, alerts for big discounts and cancelled bills, owner approval, cash book and salary.'],
  ['Sell beyond the counter', 'Your own online shop page, appointment booking, home delivery orders and a “scan for your bill” QR.'],
];
const TRADES = ['Kirana and supermarkets', 'Clothing and boutiques', 'Tailors', 'Opticians', 'Jewellers', 'Pharmacies', 'Mobile and electronics', 'Salons and spas', 'Restaurants and cafés', 'Bakeries and sweets', 'Hardware', 'Schools and coaching', 'Laundry and repairs'];
const SHOTS = [['home', 'Home screen with today’s sales'], ['newbill_top', 'Making a bill'], ['whatsapp', 'Bill on WhatsApp'], ['reminders', 'Today’s reminders'], ['upi_qr', 'UPI QR for the bill amount'], ['gst', 'GST report']];

// tilltalk.in — the public front page for visitors who aren't logged in.
export default function Landing() {
  const [plans, setPlans] = useState([]);
  const [addons, setAddons] = useState([]);
  useEffect(() => {
    document.title = 'TillTalk: billing that brings your customers back';
    supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans(data || []));
    supabase.from('addons').select('*').order('sort').then(({ data }) => setAddons((data || []).filter((a) => +a.price > 0)));
    return () => { document.title = 'TillTalk'; };
  }, []);
  const inc = (id) => plans.filter((p) => (p.addons || []).includes(id)).map((p) => p.name);
  return (
    <div className="site">
      <header className="lhead">
        <Link to="/" className="brand" aria-label="TillTalk home"><Logo h={40} /></Link>
        <nav><a href="#features">Features</a><a href="#pricing">Pricing</a><Link to="/help">Help</Link><Link className="chip" to="/login">Log in</Link></nav>
      </header>

      <section className="hero2">
        <div>
          <p className="eyebrow2">Billing app for Indian shops</p>
          <h1>Billing that brings your customers back.</h1>
          <p className="lead2">GST bills, UPI payments, WhatsApp bills and reminders, stock and reports, on any phone, in 8 languages. Start free in 5 minutes.</p>
          <div className="row" style={{ maxWidth: 440 }}>
            <Link className="btn" to="/register">Start free</Link>
            <Link className="btn ghost" to="/login">Log in</Link>
          </div>
          <p className="small mut">No app to install. No card needed. Works offline too.</p>
        </div>
        <img className="shot big" src="/shots/home.webp" alt="TillTalk home screen showing today’s sales, a 14-day chart and shop tools" width="360" height="779" />
      </section>

      <section id="features" className="block">
        <h2>Everything a shop needs, in one app</h2>
        <div className="fgrid">
          {FEATURES.map(([h, p]) => <div className="card" key={h}><h3>{h}</h3><p className="mut" style={{ margin: 0 }}>{p}</p></div>)}
        </div>
      </section>

      <section className="block">
        <h2>See it on a phone</h2>
        <div className="shots">{SHOTS.map(([f, a]) => <figure key={f}><img className="shot" src={`/shots/${f}.webp`} alt={a} loading="lazy" width="360" height="779" /><figcaption className="small mut">{a}</figcaption></figure>)}</div>
      </section>

      <section className="block">
        <h2>Made for your kind of shop</h2>
        <div className="chips">{TRADES.map((t) => <span key={t} className="chip">{t}</span>)}</div>
        <p className="mut">Special tools for tailors (measurements), opticians (eye tests), jewellers (gold rate and old-gold exchange), restaurants (tables and kitchen tickets), salons (appointments), pharmacies (expiry by batch), electronics (IMEI and warranty) and schools (fees by class).</p>
      </section>

      <section id="pricing" className="block">
        <h2>Simple prices. Start free.</h2>
        <p className="mut">Pay yearly and get 2 months free. Every paid feature is free for the first 30 days.</p>
        <div className="pgrid">
          {plans.map((p) => (
            <div className={'card' + (p.id === 'growth' ? ' best' : '')} key={p.id}>
              {p.id === 'growth' && <span className="tag ok" style={{ justifySelf: 'start' }}>Most popular</span>}
              <h3 style={{ fontSize: 22 }}>{p.name}</h3>
              <b style={{ fontSize: 30 }}>{+p.price ? <>{inr(p.price)}<span className="small mut"> /month</span></> : 'Free'}</b>
              {+p.price > 0 && <span className="small" style={{ color: 'var(--good)' }}>or {inr(p.price * 10)} a year</span>}
              <ul className="ticks">
                <li>{p.max_customers ? `${p.max_customers.toLocaleString('en-IN')} customers` : 'Unlimited customers'}</li>
                <li>{p.max_bills ? `${p.max_bills} bills a month` : 'Unlimited bills'}</li>
                <li>{p.max_staff ? `${p.max_staff} staff login${p.max_staff > 1 ? 's' : ''}` : 'Owner login'}</li>
                {p.auto_reminders && <li>Daily reminders</li>}
                {p.offers && <li>Offers to customer groups</li>}
                {(p.addons || []).length > 0 && <li>{(p.addons || []).length === addons.length && addons.length ? 'All add-ons included' : `${p.addons.length} add-ons included`}</li>}
              </ul>
            </div>
          ))}
        </div>
        {addons.length > 0 && <>
          <h3 style={{ marginTop: 24 }}>Add-ons</h3>
          <div className="list">
            {addons.map((a) => <div className="item" key={a.id} style={{ cursor: 'default' }}><div className="grow">{a.name}<div className="small mut">{a.description}{inc(a.id).length ? ` · included in ${inc(a.id).join(' and ')}` : ''}</div></div><b>{inr(a.price)}/mo</b></div>)}
          </div>
        </>}
      </section>

      <section className="block cta">
        <h2>Your first bill takes 5 minutes</h2>
        <ol className="steps2"><li>Register your shop on your phone</li><li>Import customers from Excel or your contacts</li><li>Make a bill and send it on WhatsApp</li></ol>
        <Link className="btn" to="/register">Start free</Link>
      </section>

      <footer className="foot">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><AppIcon size={22} />© {new Date().getFullYear()} TillTalk</span>
        <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/help">Help</Link>
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </footer>
    </div>
  );
}
