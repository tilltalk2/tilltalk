import { Link } from 'react-router-dom';

// A grid of big tappable tiles: icon in a coloured circle, a label, an optional note and badge.
export function Tiles({ items }) {
  return (
    <div className="tiles">
      {items.filter(Boolean).map((t) => (
        <Link key={t.to} to={t.to} className="tile" style={{ '--tc': t.color || 'var(--acc)' }}>
          <span className="ti" aria-hidden="true">{t.icon}</span>
          <span className="tl">{t.label}</span>
          {t.sub && <span className="ts">{t.sub}</span>}
          {t.badge ? <span className={'tb' + (t.warn ? ' w' : '')}>{t.badge}</span> : null}
        </Link>
      ))}
    </div>
  );
}

export const C = { pink: '#ff8fa3', green: '#7fd6a4', amber: '#ffc46b', blue: '#8fb8ff', violet: '#c4a1ff', teal: '#6fd3d0', red: '#ff7a7a' };
