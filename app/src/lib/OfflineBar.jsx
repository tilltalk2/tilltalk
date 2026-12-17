import { useEffect, useState } from 'react';
import { queued, onQueue, syncQueue, dropQueued } from './offline.js';
import { inr, tstr, dstr } from './format.js';
import { toast } from './session.jsx';

// Shows when the phone is offline and how many bills are waiting to be sent.
export default function OfflineBar() {
  const [q, setQ] = useState(queued);
  const [online, setOnline] = useState(navigator.onLine);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const off = onQueue(setQ);
    const go = async () => { setOnline(navigator.onLine); const n = await syncQueue(); if (n) toast(`${n} bill${n === 1 ? '' : 's'} made offline ${n === 1 ? 'was' : 'were'} sent`); };
    const down = () => setOnline(false);
    window.addEventListener('online', go); window.addEventListener('offline', down);
    go();
    const t = setInterval(go, 30000);
    return () => { off(); window.removeEventListener('online', go); window.removeEventListener('offline', down); clearInterval(t); };
  }, []);
  const failed = q.filter((x) => x.error);
  if (online && !q.length) return null;
  return (
    <div className="offbar" role="status">
      <button onClick={() => setOpen(!open)}>
        {!online ? 'No internet. ' : ''}
        {q.length ? `${q.length} bill${q.length === 1 ? '' : 's'} waiting to be sent` : 'Bills you make are saved on this phone.'}
        {failed.length ? ` · ${failed.length} need attention` : ''}
      </button>
      {open && q.map((x) => (
        <div key={x.args.p_client_ref} className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
          <span style={{ flex: 1 }}>{x.info?.name || x.info?.phone || 'Walk-in'} · {inr(x.info?.total)} · {dstr(x.made_at)} {tstr(x.made_at)}{x.error ? <><br /><b>Couldn't save: {x.error}</b></> : ''}</span>
          {x.error && <button className="chip" onClick={() => dropQueued(x.args.p_client_ref)}>Remove</button>}
        </div>
      ))}
    </div>
  );
}
