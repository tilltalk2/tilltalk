// Words on the public website (tilltalk.in), in the 8 app languages.
// English is the base; other languages are in site_text_in.js.
// Translations should be checked by a native speaker before wide release.
import { getLang } from './i18n.js';
import IN from './site_text_in.js';

export const EN = {
  nav_features: 'Features', nav_pricing: 'Pricing', nav_faq: 'Questions', nav_help: 'Help', login: 'Log in', start: 'Start free',
  eyebrow: 'Billing app for Indian shops',
  h1: 'Billing that brings your customers back.',
  lead: 'GST bills, UPI payments, WhatsApp bills and reminders, stock and reports, on any phone, in 8 languages. Start free in 5 minutes.',
  note: 'No app to install. No card needed. Works offline too.',
  t_gst: 'GST-ready bills', t_upi: 'UPI payments', t_lang: '8 Indian languages', t_off: 'Works offline', t_india: 'Data kept in India', t_card: 'No card needed',
  d_bill: 'Bill', d_total: 'Total', d_send: 'Send on WhatsApp', d_from: 'Your bill from Sri Lakshmi Textiles', d_pay: 'Pay by UPI', d_paid: 'Paid. Thank you, visit again!',
  d_i1: 'Cotton saree', d_i2: 'Kurta set', d_i3: 'Dupatta',
  f_title: 'Everything a shop needs, in one app',
  f1h: 'GST bills in seconds', f1p: 'Tap items or scan barcodes. Split cash and UPI, hold a bill, sell by weight, print or send on WhatsApp.',
  f2h: 'Get paid by UPI', f2p: 'A QR for the exact amount on every bill, and a pay link in every udhaar reminder.',
  f3h: 'Customers come back', f3p: 'A ready list every morning: thank-you, birthday, “we miss you” and payment reminders.',
  f4h: 'Offers that work', f4p: 'Send an offer to regulars or big spenders, and see how many bills it brought.',
  f5h: 'Loyalty, vouchers, wallet', f5p: 'Points on every bill, referral codes, gift vouchers, advance money and memberships.',
  f6h: 'Stock, GST and profit', f6p: 'Stock that updates itself, reorder on WhatsApp, GSTR-1 files and monthly profit and loss.',
  f7h: 'Staff under control', f7p: 'A login for each person, alerts for big discounts and cancelled bills, cash book and salary.',
  f8h: 'Sell beyond the counter', f8p: 'Your own online shop page, appointment booking, home delivery and a “scan for your bill” QR.',
  tr_title: 'Made for your kind of shop', tr_sub: 'Tap your shop to see what TillTalk does for you.',
  tr_kirana: 'Kirana', tr_kirana1: 'Scan barcodes or sell loose items by weight', tr_kirana2: 'Udhaar book with WhatsApp reminders and UPI link', tr_kirana3: 'Reorder from suppliers on WhatsApp when stock runs low',
  tr_clothes: 'Clothes', tr_clothes1: 'Sizes and colours for every item', tr_clothes2: 'Festival offers to your best customers', tr_clothes3: 'Easy returns and exchanges',
  tr_medical: 'Medical', tr_medical1: 'Batch and expiry for every medicine', tr_medical2: 'List of medicines expiring soon', tr_medical3: 'Refill reminders when a customer is due',
  tr_salon: 'Salon', tr_salon1: 'Online appointment booking', tr_salon2: 'Memberships and visit packages', tr_salon3: '“We miss you” messages for regulars',
  tr_food: 'Restaurant', tr_food1: 'Tables and running bills', tr_food2: 'Kitchen slips (KOT) from the bill', tr_food3: 'Feedback and Google review requests',
  tr_mobile: 'Mobile shop', tr_mobile1: 'IMEI and serial number on the bill', tr_mobile2: 'Warranty lookup by number', tr_mobile3: 'Repair jobs with advance and status',
  tr_gold: 'Jewellery', tr_gold1: 'Today’s gold rate and making charges', tr_gold2: 'Old-gold exchange on the bill', tr_gold3: 'Savings schemes and advances',
  tr_tailor: 'Tailor', tr_tailor1: 'Customer measurements saved', tr_tailor2: 'Delivery dates and job status', tr_tailor3: '“Ready to collect” message on WhatsApp',
  c_title: 'How much more could you sell?', c_cust: 'Customers a day', c_bill: 'Average bill (₹)', c_lift: 'More repeat visits from reminders',
  c_extra: 'Extra sales a month', c_times: 'about {x} times the Growth plan price', c_note: 'An estimate, not a promise. It assumes 26 working days a month.',
  b_title: 'Paper book or TillTalk?', b_before: 'Before', b_after: 'With TillTalk',
  b1: 'Bills written by hand, totals done twice', b2: 'Udhaar forgotten in an old notebook', b3: 'No idea who stopped coming', b4: 'Stock counted at the end of the month',
  a1: 'Bill made and sent on WhatsApp in seconds', a2: 'Credit reminders with a UPI link, every day', a3: 'A list of customers to call back each morning', a4: 'Low stock shown the moment it happens',
  s_title: 'Shop owners using TillTalk',
  sh_title: 'See it on a phone', sh_home: 'Home screen', sh_bill: 'Making a bill', sh_wa: 'Bill on WhatsApp', sh_rem: 'Today’s reminders', sh_upi: 'UPI QR for the bill', sh_gst: 'GST report',
  p_title: 'Simple prices. Start free.', p_sub: 'Pay yearly and get 2 months free. Every paid feature is free for the first 30 days.',
  p_pop: 'Most popular', p_month: '/month', p_free: 'Free', p_year: 'or {x} a year',
  p_cust: '{x} customers', p_custu: 'Unlimited customers', p_bills: '{x} bills a month', p_billsu: 'Unlimited bills', p_staff: '{x} staff logins', p_owner: 'Owner login', p_freedays: 'Free for {x} days', p_billst: '{x} bills', p_wa: '{x} WhatsApp messages',
  p_rem: 'Daily reminders', p_off: 'Offers to customer groups', p_alladd: 'All add-ons included', p_add: '{x} add-ons included', p_addons: 'Add-ons', p_incl: 'included in',
  q_title: 'Questions shop owners ask',
  q1: 'Do I need a computer?', a1q: 'No. TillTalk works on any Android phone or iPhone. A computer or tablet works too.',
  q2: 'Does it work without internet?', a2q: 'Yes. Bills made offline are saved on the phone and sent when the internet comes back.',
  q3: 'Can my staff use it?', a3q: 'Yes. Each person gets their own login, and you choose what they can see and do.',
  q4: 'Do I need a printer?', a4q: 'No. Bills go to customers on WhatsApp. If you want paper bills, any Bluetooth receipt printer works.',
  q5: 'Is my data safe?', a5q: 'Your data is kept in India, each shop can only see its own data, and you can download a backup any time.',
  q6: 'What if I stop paying?', a6q: 'Your bills and customers are kept and you can download them any time. Billing starts again as soon as you pay.',
  cta_title: 'Your first bill takes 5 minutes', cta1: 'Register your shop on your phone', cta2: 'Import customers from Excel or your contacts', cta3: 'Make a bill and send it on WhatsApp',
  wa: 'Chat with us on WhatsApp', wa_msg: 'Hi, I want to know more about TillTalk for my shop.',
  privacy: 'Privacy', terms: 'Terms', lang: 'Language',
};

export function siteText() {
  const d = { ...EN, ...(IN[getLang()] || {}) };
  return (k, x) => (d[k] || EN[k] || k).replace('{x}', x ?? '');
}
