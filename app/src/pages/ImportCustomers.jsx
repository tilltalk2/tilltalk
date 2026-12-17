import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { MONTHS } from '../lib/format.js';
import { Back } from '../lib/ui.jsx';
import { FIELDS, readAny, parseCSV, guessColumns, buildRows, contactsSupported, pickContacts } from '../lib/importers.js';

const BATCH = 500;

export default function ImportCustomers() {
  const { store, plan } = useSession();
  const [rows, setRows] = useState(null);
  const [cols, setCols] = useState(null);
  const [src, setSrc] = useState('');
  const [paste, setPaste] = useState('');
  const [err, setErr] = useState('');
  const [prog, setProg] = useState(null);
  const [done, setDone] = useState(null);

  function take(r, label) {
    setErr('');
    if (!r || r.length === 0) { setErr('That file looks empty.'); return; }
    const g = guessColumns(r);
    if (g.map.phone == null) { setErr('Couldn\'t find a column of 10-digit mobile numbers in that file.'); }
    setRows(r); setCols(g); setSrc(label); setDone(null);
  }
  async function onFile(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { setErr('That file is over 15 MB. Split it into smaller files.'); return; }
    try { take(await readAny(f), f.name); } catch (x) { setErr(x.message || 'Couldn\'t read that file.'); }
  }
  async function contacts() {
    try { take(await pickContacts(), 'phone contacts'); } catch { setErr('Contacts weren\'t shared.'); }
  }

  const res = useMemo(() => (rows && cols ? buildRows(rows, cols) : null), [rows, cols]);

  async function run() {
    setErr('');
    const tot = { added: 0, updated: 0, skipped: 0, over_limit: 0 };
    const list = res.good;
    setProg(0);
    for (let i = 0; i < list.length; i += BATCH) {
      const { data, error } = await supabase.rpc('import_customers', { p_store: store.id, p_rows: list.slice(i, i + BATCH) });
      if (error) { setErr(friendly(error)); setProg(null); return; }
      for (const k of Object.keys(tot)) tot[k] += data[k] || 0;
      setProg(Math.min(list.length, i + BATCH));
      if (data.over_limit) break;
    }
    setProg(null); setDone(tot);
  }

  if (done) return (
    <>
      <Back title="Import customers" />
      <div className="card">
        <h3>Import finished</h3>
        <p style={{ margin: 0 }}><b>{done.added}</b> new customers added{done.updated ? <>, <b>{done.updated}</b> already here were filled in</> : ''}.</p>
        {done.skipped > 0 && <p className="small mut" style={{ margin: 0 }}>{done.skipped} numbers weren't valid mobile numbers and were left out.</p>}
        {done.over_limit > 0 && <p className="err" style={{ margin: 0 }}>Your plan's customer limit was reached, so the rest weren't added. <Link to="/settings">Upgrade your plan</Link> and import the same file again: customers already added won't be repeated.</p>}
        <p className="small mut" style={{ margin: 0 }}>Imported customers haven't agreed to WhatsApp offers yet. Reminders about their own bills are fine; ask them to agree the next time they visit before you send offers.</p>
        <div className="row"><Link className="btn" to="/customers">See customers</Link><button className="btn ghost" onClick={() => { setRows(null); setDone(null); }}>Import more</button></div>
      </div>
    </>
  );

  return (
    <>
      <Back title="Import customers" />
      {!rows && (
        <div className="card">
          <h3>Bring in your old customers</h3>
          <p className="small mut" style={{ margin: 0 }}>From an Excel sheet, a CSV file, your old billing software's export, or your phone's contacts (.vcf). Only names and mobile numbers are needed; birthdays and past spending are picked up if they're there.</p>
          <label className="btn">Choose a file<input type="file" accept=".xlsx,.csv,.txt,.vcf,text/csv,text/vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} hidden /></label>
          {contactsSupported() && <button className="btn ghost" onClick={contacts}>Pick from this phone's contacts</button>}
          <details>
            <summary className="small">Or paste a list</summary>
            <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Ravi Kumar, 98765 43210\nSunita, 9123456780'} aria-label="Paste customers" style={{ width: '100%', marginTop: 8 }} />
            <button className="btn ghost" disabled={!paste.trim()} onClick={() => take(parseCSV(paste), 'pasted list')}>Use this list</button>
          </details>
          <p className="small mut" style={{ margin: 0 }}>To get your phone's contacts as a file: on Android open Contacts → Settings → Export; on iPhone open icloud.com/contacts, select all and choose Export vCard.</p>
          {err && <p className="err">{err}</p>}
        </div>
      )}

      {rows && res && (
        <>
          <div className="card">
            <h3>Check the columns</h3>
            <p className="small mut" style={{ margin: 0 }}>From {src}: {rows.length - (cols.hasHeader ? 1 : 0)} rows. Make sure each field points at the right column.</p>
            <label className="sw"><input type="checkbox" checked={cols.hasHeader} onChange={(e) => setCols({ ...cols, hasHeader: e.target.checked })} /> The first row is column titles</label>
            <div className="grid2">
              {FIELDS.map(([f, l]) => (
                <label key={f}>{l}
                  <select value={cols.map[f] ?? ''} onChange={(e) => setCols({ ...cols, map: { ...cols.map, [f]: e.target.value === '' ? undefined : +e.target.value } })}>
                    <option value="">{f === 'phone' ? 'Pick a column' : 'Not in file'}</option>
                    {Array.from({ length: cols.width }, (_, i) => <option key={i} value={i}>{colName(rows, cols, i)}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div className="card">
            <h3>Preview</h3>
            <div className="list">
              {res.good.slice(0, 5).map((c) => (
                <div className="item" key={c.phone} style={{ cursor: 'default' }}>
                  <div className="grow">{c.name || <span className="mut">No name</span>}<div className="small mut">{c.phone}{c.birth_month ? ` · birthday ${c.birth_day || ''} ${MONTHS[c.birth_month - 1]}` : ''}{c.prev_spend ? ` · spent ₹${c.prev_spend}` : ''}{c.prev_visits ? ` · ${c.prev_visits} visits` : ''}</div></div>
                </div>
              ))}
              {!res.good.length && <p className="empty">No valid mobile numbers found with these columns.</p>}
            </div>
            <p className="small" style={{ margin: 0 }}><b>{res.good.length}</b> customers ready to import{res.dupes ? ` · ${res.dupes} repeated numbers merged` : ''}{res.bad.length ? ` · ${res.bad.length} row${res.bad.length === 1 ? '' : 's'} without a valid mobile number will be left out` : ''}.</p>
            {plan?.max_customers > 0 && <p className="small mut" style={{ margin: 0 }}>Your {plan.name} plan allows {plan.max_customers.toLocaleString('en-IN')} customers in total.</p>}
            {err && <p className="err">{err}</p>}
            <div className="row">
              <button className="btn" disabled={!res.good.length || prog != null} onClick={run}>
                {prog != null ? `Importing… ${prog} of ${res.good.length}` : `Import ${res.good.length} customers`}
              </button>
              <button className="btn ghost" disabled={prog != null} onClick={() => setRows(null)}>Choose another file</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function colName(rows, cols, i) {
  const h = cols.hasHeader ? String(rows[0][i] ?? '').trim() : '';
  const sample = rows.slice(cols.hasHeader ? 1 : 0).map((r) => r[i]).find((v) => v != null && String(v).trim() !== '');
  const s = sample instanceof Date ? sample.toISOString().slice(0, 10) : String(sample ?? '').slice(0, 24);
  return `${h || `Column ${i + 1}`}${s ? ` (e.g. ${s})` : ''}`;
}
