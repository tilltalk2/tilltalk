import { Logo, AppIcon, PoweredBy, useBrandSite } from '../lib/brand.jsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SUPPORT_EMAIL } from './Legal.jsx';

// [title, steps[], picture?]
const TOPICS = [
  ['Getting started', [
    'Register your shop with your mobile number. TillTalk checks new shops and switches them on, usually within a day.',
    'Settings → Store profile: add your UPI ID and GSTIN (if you have one). Settings → Bills and printing: your address and logo.',
    'Settings → Products: add your products, or Stock → “Add products from Excel” to add many at once.',
    'Customers → Import: bring your old customers from Excel or your phone’s contacts.',
    'Tap New bill and make your first bill. The checklist on the Home screen shows what’s left.',
  ]],
  ['Install TillTalk on your phone', [
    'Open TillTalk in Chrome on Android (or Safari on iPhone).',
    'Android: tap ⋮ → “Add to Home screen” or “Install app”. iPhone: tap Share → “Add to Home Screen”.',
    'TillTalk now opens like an app, full screen, from your Home screen.',
  ]],
  ['Make a bill', [
    'Tap New bill. Type the customer’s mobile number (or leave it empty for a walk-in).',
    'Tap products to add them, search, or tap Scan to use the camera. A USB or Bluetooth barcode scanner also works in the search box.',
    'Change quantities with − and +. Loose items ask for the weight or the amount in ₹.',
    'Add a discount or an offer code if needed, choose Cash, UPI, Card, Credit or Split, and tap Save bill.',
    'On the bill, tap Send on WhatsApp, Print, or show the UPI QR.',
  ], 'newbill_top'],
  ['Scan many items quickly', [
    'On a new bill tap Scan. The camera stays open.',
    'Show each barcode: a beep means it was added. Hold an item still and it counts once; move it away and show it again to add another.',
    'An unknown barcode gives a low beep: add that barcode to a product in Settings → Products.',
    'Tap Done when finished. No barcode? Stock → Print labels makes barcode stickers for your products.',
  ]],
  ['Get paid by UPI', [
    'Add your UPI ID in Settings → Store profile.',
    'Choose UPI when saving a bill: a QR for the exact amount appears. The customer scans it with any UPI app.',
    'Check that the money arrived in your bank or UPI app, then tap “Payment received”. Only then can the bill be sent.',
    'Every week or month, use “Match UPI with bank” to catch any UPI bill with no money behind it.',
  ], 'upi_qr'],
  ['Credit (udhaar) and reminders', [
    'Choose Credit when saving the bill. The customer’s mobile number is needed.',
    'Reminders → “Ready to send today” lists payment reminders with a UPI pay link, plus thank-you, birthday and win-back messages.',
    'When the customer pays, open the bill and tap “Paid in cash” or “Paid by UPI”.',
    'Customer page → “Account statement (khata)” shows all credit bills and payments, to print or send.',
  ], 'reminders'],
  ['Returns and exchanges', [
    'Open the bill and tap “Return items”. Enter how many of each item came back.',
    'Choose how the money goes back: cash, UPI, store credit (wallet), or taken off their dues.',
    'Stock goes back up and a credit note is made for your GST records.',
  ]],
  ['Printing bills', [
    'On a bill tap Print, and choose receipt (58 or 80 mm) or A4 tax invoice.',
    'Your phone’s print screen opens. Pick your printer, or “Save as PDF” to share the bill as a file.',
    'Bluetooth thermal printer on Android: install a print service app such as RawBT, pair the printer, and choose it in the print screen.',
    'Set the receipt width, logo, address and terms in Settings → Bills and printing.',
  ]],
  ['Offers and loyalty', [
    'Offers: choose a group (all, regulars, big spenders, birthday month, haven’t visited lately), write the offer or pick a festival message, and send.',
    'Offers go only to customers who agreed to get them: tick “Agrees to get offers” on their bill, or let them scan your counter QR.',
    'Loyalty: switch on points in Settings, set how many rupees earn a point and what a point is worth. Customers use points on the bill.',
  ], 'loyalty'],
  ['Stock and purchases', [
    'Turn on “Keep count of stock” for a product and set “Warn me at” to see low stock.',
    'Stock → Record goods bought adds stock and keeps your supplier bills and dues.',
    'Stock → Reorder and suppliers makes a purchase order and sends it on WhatsApp.',
  ], 'stock'],
  ['Staff logins', [
    'Settings → “Add staff login”: give each person their own login as cashier or manager.',
    'Cashiers make bills; managers can also edit or cancel bills, see reports and change products.',
    'Switch a login off any time. Every edit, cancellation and big discount shows who did it, and alerts you.',
  ]],
  ['Cash book and day close', [
    'Cash book: enter the opening cash in the morning and expenses through the day.',
    'At closing, count the cash and close the day: TillTalk shows what should be in the drawer and any shortage.',
    'Day summary sends today’s sales, profit and cash to your WhatsApp.',
  ]],
  ['No internet?', [
    'You can keep making bills without internet. They are saved on the phone and sent automatically when you’re back online.',
    'A bar at the top shows how many bills are waiting to be sent.',
  ]],
  ['GST reports for your accountant', [
    'GST report (on the Home screen): pick the month, and download the files laid out like GSTR-1 (B2B, B2C, HSN, credit notes).',
    'Backup and Tally: a full Excel backup, and a sales file to import into Tally.',
  ], 'gst'],
  ['Add-ons and paying for TillTalk', [
    'Settings → Plan shows your plan. Settings → Add-ons shows extras and what’s included in your plan.',
    'To pay, scan the UPI QR shown, then type the UPI reference number (UTR) from your payment app. TillTalk switches it on once the money arrives.',
  ]],
];

// /help — short how-to guides, for shops and their staff.
export default function Help({ standalone }) {
  useBrandSite(!!standalone);
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  const shown = TOPICS.filter(([t, s]) => !ql || t.toLowerCase().includes(ql) || s.some((x) => x.toLowerCase().includes(ql)));
  const body = (
    <>
      <h1 style={{ fontSize: 30 }}>Help</h1>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help, e.g. printer, UPI, return" aria-label="Search help" />
      <div style={{ display: 'grid', gap: 10 }}>
        {shown.map(([t, steps, pic]) => (
          <details className="card" key={t} open={!!ql && shown.length <= 3}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 17 }}>{t}</summary>
            <ol style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 6 }}>{steps.map((s, k) => <li key={k}>{s}</li>)}</ol>
            {pic && <img src={`/shots/${pic}.webp`} alt="" loading="lazy" width="240" style={{ width: 240, maxWidth: '100%', borderRadius: 18, border: '6px solid #000' }} />}
          </details>
        ))}
        {!shown.length && <p className="empty">Nothing found. Try another word, or write to us.</p>}
      </div>
      <div className="card">
        <b>Still stuck?</b>
        <span className="mut">Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your shop name and mobile number, and a screenshot if you can.</span>
      </div>
    </>
  );
  if (!standalone) return body;
  return (
    <div className="legal">
      <header className="lhead"><Link to="/" className="brand" aria-label="TillTalk home"><Logo h={36} /></Link><Link to="/login" className="chip">Log in</Link></header>
      <article style={{ display: 'grid', gap: 14 }}>{body}</article>
    </div>
  );
}

// /setup-sheet — a printable page to take on a sales visit and set a shop up on the spot.
export function SetupSheet() {
  const line = (l) => <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', margin: '10px 0' }}><span style={{ whiteSpace: 'nowrap' }}>{l}</span><span style={{ flex: 1, borderBottom: '1px solid #000', height: 18 }} /></div>;
  const box = (l) => <div style={{ margin: '6px 0' }}>☐ {l}</div>;
  return (
    <div style={{ background: '#fff', color: '#000', minHeight: '100vh', padding: 24, font: '14px/1.5 Arial, sans-serif' }}>
      <style>{'@page { size: A4; margin: 12mm } @media print { .noprint { display: none } } html,body,#root{background:#fff!important;color:#000!important}'}</style>
      <div className="noprint" style={{ marginBottom: 12, display: 'flex', gap: 8 }}><button className="btn" onClick={() => window.print()}>Print</button><Link className="btn ghost" to="/help" style={{ color: '#000', borderColor: '#999' }}>Back</Link></div>
      <Link to="/" aria-label="TillTalk home page" style={{ lineHeight: 0 }}><img src="/brand/logo.svg" alt="TillTalk" style={{ height: 40, display: 'block' }} /></Link>
      <h1 style={{ fontSize: 24, color: '#000' }}>Shop setup sheet</h1>
      <p style={{ margin: '4px 0 14px' }}>Fill this in with the owner, then set the shop up on their phone in about 15 minutes.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 28px' }}>
        <div>
          <h2 style={{ fontSize: 16, color: '#000' }}>Shop details</h2>
          {line('Shop name')}{line('Owner name')}{line('Owner mobile')}{line('Type of shop')}{line('City')}{line('GSTIN')}{line('UPI ID')}
          {line('Plan')}{line('Add-ons')}
        </div>
        <div>
          <h2 style={{ fontSize: 16, color: '#000' }}>Staff logins</h2>
          {line('1. Name / mobile / role')}{line('2. Name / mobile / role')}{line('3. Name / mobile / role')}
          <h2 style={{ fontSize: 16, color: '#000', marginTop: 14 }}>Where their data is now</h2>
          {box('Products in Excel / another billing app')}{box('Customers in Excel / phone contacts / a register')}{box('Printer: none / Bluetooth 58 mm / 80 mm / A4')}{box('Barcode scanner: camera / USB / Bluetooth')}
        </div>
      </div>
      <h2 style={{ fontSize: 16, color: '#000', marginTop: 16 }}>During the visit</h2>
      <div style={{ columns: 2, columnGap: 28 }}>
        {box('Owner opens tilltalk.in on their phone and taps Start free')}
        {box('Owner sets their own password (never write it down here)')}
        {box('TillTalk admin approves the shop')}
        {box('Install on the Home screen (Add to Home screen)')}
        {box('Choose language')}
        {box('Settings → Store profile: UPI ID, GSTIN')}
        {box('Settings → Bills and printing: logo, address, printer width')}
        {box('Add products, or Stock → Add products from Excel')}
        {box('Customers → Import from Excel or contacts')}
        {box('Make a test bill, send on WhatsApp, show the UPI QR')}
        {box('Print a receipt on their printer')}
        {box('Add staff logins')}
        {box('Print the “Scan for your bill” counter poster')}
        {box('Turn on reminders and loyalty points')}
        {box('Show Reminders → Ready to send today')}
        {box('Explain the 30-day free add-ons and the plan payment by UPI')}
      </div>
      <h2 style={{ fontSize: 16, color: '#000', marginTop: 16 }}>Notes</h2>
      {line('')}{line('')}{line('')}
      <p style={{ marginTop: 18 }}>Help: tilltalk.in/help · {SUPPORT_EMAIL}</p>
    </div>
  );
}
