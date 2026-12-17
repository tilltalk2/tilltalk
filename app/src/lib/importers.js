// Read customer lists from CSV, Excel (.xlsx), phone contacts (.vcf) or
// pasted text, and turn them into rows for import_customers().

export const FIELDS = [
  ['name', 'Name'],
  ['phone', 'Mobile'],
  ['birthday', 'Birthday'],
  ['prev_spend', 'Total spent so far'],
  ['prev_visits', 'Number of visits'],
  ['prev_last_visit', 'Last visit date'],
  ['gstin', 'GSTIN'],
];

const HINTS = {
  name: /^(customer\s*)?(full\s*)?name|^customer$|^party|^client/i,
  phone: /mobile|phone|contact|whats\s*app|cell|number|^mob|^ph/i,
  birthday: /birth|dob|b'?day/i,
  prev_spend: /^(?!.*(visit|count|times|date|no\b)).*(spen[dt]|total|amount|purchase|sales|value|revenue)/i,
  prev_visits: /^(?!.*(last|date|amount|value)).*(visit|bills?|count|orders?|times|invoices)/i,
  prev_last_visit: /last|recent|date/i,
  gstin: /gst/i,
};

// ---- CSV ----------------------------------------------------------------
export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

// ---- vCard (phone contacts export) ---------------------------------------
export function parseVCF(text) {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let cur = null;
  const val = (l) => decodeQP(l.slice(l.indexOf(':') + 1), /QUOTED-PRINTABLE/i.test(l.slice(0, l.indexOf(':')))).replace(/\\([,;\\])/g, '$1').trim();
  for (const l of lines) {
    const key = l.slice(0, l.indexOf(':')).toUpperCase().replace(/^ITEM\d+\./, '');
    if (/^BEGIN:VCARD/i.test(l)) cur = { name: '', phones: [], birthday: '' };
    else if (/^END:VCARD/i.test(l)) { if (cur) out.push(cur); cur = null; }
    else if (!cur) continue;
    else if (key.startsWith('FN')) cur.name = val(l);
    else if (key.startsWith('N') && !cur.name && (key === 'N' || key.startsWith('N;'))) cur.name = val(l).split(';').filter(Boolean).reverse().join(' ');
    else if (key.startsWith('TEL')) cur.phones.push({ v: val(l), cell: /CELL|MOBILE/i.test(key) });
    else if (key.startsWith('BDAY')) cur.birthday = val(l);
  }
  const rows = [['Name', 'Mobile', 'Birthday']];
  for (const c of out) {
    // prefer a mobile number; several contacts may share one person
    const mobiles = c.phones.filter((p) => isMobile(p.v));
    const p = (mobiles.find((x) => x.cell) || mobiles[0] || c.phones[0]);
    if (p) rows.push([c.name, p.v, c.birthday]);
  }
  return rows;
}
function decodeQP(s, on) {
  if (!on) return s;
  try {
    const bytes = s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    return decodeURIComponent(escape(bytes));
  } catch { return s; }
}

// ---- Excel ----------------------------------------------------------------
export async function parseXLSX(file) {
  const { readSheet } = await import('read-excel-file/browser');
  const rows = await readSheet(file);
  return rows.map((r) => r.map((c) => (c == null ? '' : c))).filter((r) => r.some((x) => String(x).trim() !== ''));
}

export async function readAny(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.xlsx')) return parseXLSX(file);
  if (n.endsWith('.xls')) throw new Error('This is an old Excel file (.xls). Open it in Excel or Google Sheets and save it as .xlsx or .csv, then try again.');
  const text = await file.text();
  if (n.endsWith('.vcf') || /^BEGIN:VCARD/im.test(text.slice(0, 2000))) return parseVCF(text);
  return parseCSV(text);
}

// ---- Numbers and dates ------------------------------------------------------
export function cleanPhone(v) {
  let d = String(v ?? '').replace(/\.0+$/, '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
export const isMobile = (v) => /^[6-9]\d{9}$/.test(cleanPhone(v));

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Returns {y,m,d} or null. Indian order (day first) for 12/05/1990.
export function parseDay(v) {
  if (v instanceof Date && !isNaN(v)) return { y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate() };
  if (typeof v === 'number' && v > 20000 && v < 80000) { const t = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return parseDay(t); }
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/))) return ok(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^--(\d{2})-?(\d{2})$/))) return ok(null, +m[1], +m[2]);      // vCard birthday without year
  if ((m = s.match(/^(\d{1,2})[\/\-. ](\d{1,2})(?:[\/\-. ](\d{2,4}))?$/))) return ok(m[3] ? yr(+m[3]) : null, +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[\s\-\/]*([a-z]{3})[a-z]*\.?(?:[\s\-\/,]*(\d{2,4}))?$/))) return MON[m[2]] ? ok(m[3] ? yr(+m[3]) : null, MON[m[2]], +m[1]) : null;
  if ((m = s.match(/^([a-z]{3})[a-z]*\.?\s*(\d{1,2})(?:[\s,]+(\d{4}))?$/))) return MON[m[1]] ? ok(m[3] ? +m[3] : null, MON[m[1]], +m[2]) : null;
  return null;
}
const yr = (y) => (y < 100 ? (y > 30 ? 1900 + y : 2000 + y) : y);
function ok(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  if (y != null && (y < 1900 || y > 2100)) return null;
  return { y, m, d };
}
const num = (v) => { const s = String(v ?? '').replace(/[₹,\s]|rs\.?|inr/gi, ''); return /^\d+(\.\d+)?$/.test(s) ? s : ''; };

// ---- Columns ---------------------------------------------------------------
// Decide whether row 0 is a header, and which column holds what.
export function guessColumns(rows) {
  const first = rows[0] || [];
  const hasHeader = first.some((c) => typeof c === 'string' && /[a-z]/i.test(c) && !isMobile(c)) && !first.some((c) => isMobile(c));
  const width = Math.max(...rows.slice(0, 50).map((r) => r.length));
  const map = {};
  if (hasHeader) {
    const used = new Set();
    for (const [f] of FIELDS) {
      const ix = first.findIndex((h, i) => !used.has(i) && HINTS[f].test(String(h)));
      if (ix >= 0) { map[f] = ix; used.add(ix); }
    }
  }
  const body = rows.slice(hasHeader ? 1 : 0, 200);
  if (map.phone == null) {
    let best = -1, bestN = 0;
    for (let i = 0; i < width; i++) { const n = body.filter((r) => isMobile(r[i])).length; if (n > bestN) { best = i; bestN = n; } }
    if (best >= 0) map.phone = best;
  }
  if (map.name == null) {
    for (let i = 0; i < width; i++) {
      if (i === map.phone) continue;
      if (body.filter((r) => /[a-z]/i.test(String(r[i] ?? ''))).length > body.length / 2) { map.name = i; break; }
    }
  }
  return { hasHeader, map, width };
}

export function buildRows(rows, { hasHeader, map }) {
  const body = rows.slice(hasHeader ? 1 : 0);
  const seen = new Set(); const good = []; const bad = []; let dupes = 0;
  for (const r of body) {
    const get = (f) => (map[f] == null ? '' : r[map[f]]);
    const phone = cleanPhone(get('phone'));
    if (!/^[6-9]\d{9}$/.test(phone)) { bad.push(r); continue; }
    if (seen.has(phone)) { dupes++; continue; }
    seen.add(phone);
    const b = parseDay(get('birthday'));
    const l = parseDay(get('prev_last_visit'));
    good.push({
      name: String(get('name') ?? '').trim().slice(0, 80),
      phone,
      birth_month: b ? b.m : null,
      birth_day: b ? b.d : null,
      prev_spend: num(get('prev_spend')),
      prev_visits: /^\d+$/.test(num(get('prev_visits'))) ? num(get('prev_visits')) : '',
      prev_last_visit: l && l.y ? `${l.y}-${String(l.m).padStart(2, '0')}-${String(l.d).padStart(2, '0')}` : '',
      gstin: String(get('gstin') ?? '').trim().toUpperCase(),
    });
  }
  return { good, bad, dupes };
}

export const contactsSupported = () => typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window;
export async function pickContacts() {
  const list = await navigator.contacts.select(['name', 'tel'], { multiple: true });
  const rows = [['Name', 'Mobile']];
  for (const c of list) {
    const tel = (c.tel || []).find(isMobile) || (c.tel || [])[0];
    if (tel) rows.push([(c.name || [])[0] || '', tel]);
  }
  return rows;
}
