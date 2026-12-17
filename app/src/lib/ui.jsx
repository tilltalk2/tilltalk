import { useNavigate } from 'react-router-dom';

const svg = (d) => (props) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{d}</svg>
);
export const Icon = {
  home: svg(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />),
  bill: svg(<><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>),
  cust: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.7 3 2.4 3.5 5.2" /></>),
  gear: svg(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>),
  back: svg(<path d="M15 5l-7 7 7 7" />),
  wa: svg(<><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" /><path d="M9 9.5c0 2.5 2 5 5 5.5" /></>),
};

export function Back({ title, right }) {
  const nav = useNavigate();
  return (
    <div className="row" style={{ alignItems: 'center' }}>
      <button className="icon" onClick={() => nav(-1)} aria-label="Back"><Icon.back /></button>
      <h2 style={{ flex: 1 }}>{title}</h2>
      {right}
    </div>
  );
}

export function Confirm({ text, yes, onYes, onNo, busy }) {
  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="card">
        <p style={{ margin: 0, fontSize: 17 }}>{text}</p>
        <div className="row">
          <button className="btn" onClick={onYes} disabled={busy}>{busy ? 'Working…' : yes}</button>
          <button className="btn ghost" onClick={onNo} disabled={busy}>Go back</button>
        </div>
      </div>
    </div>
  );
}

export const Loading = ({ text = 'Loading…' }) => <p className="mut" style={{ margin: 0 }}>{text}</p>;
