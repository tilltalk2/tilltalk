// TillTalk logo: the navy version on light screens, the cream version on dark ones.
export function Logo({ h = 36, style }) {
  return (
    <span className="logo" style={{ height: h, ...style }} role="img" aria-label="TillTalk">
      <img className="logo-l" src="/brand/logo.svg" alt="" height={h} />
      <img className="logo-d" src="/brand/logo-dark.svg" alt="" height={h} />
    </span>
  );
}
// The app icon (orange tile with the receipt-bubble), for small spots.
export const AppIcon = ({ size = 28, style }) => <img src="/brand/app-icon.svg" alt="" width={size} height={size} style={{ display: 'block', flex: 'none', ...style }} />;
// "Powered by TillTalk" line for customer-facing pages.
export const PoweredBy = ({ text = 'Powered by' }) => (
  <a href="https://tilltalk.in" target="_blank" rel="noopener" className="powered small mut">{text} <Logo h={18} /></a>
);

// Website pages use the logo's own colours (navy, cream and orange) and the TillTalk background.
import { useEffect } from 'react';
import { applyBg } from './look.js';
export function useBrandSite(on = true) {
  useEffect(() => {
    if (!on) return undefined;
    const r = document.documentElement;
    r.classList.add('brandsite');
    const prev = ['--bgimg', '--bgsize', '--bgrep'].map((k) => r.style.getPropertyValue(k));
    applyBg('tilltalk');
    return () => { r.classList.remove('brandsite'); ['--bgimg', '--bgsize', '--bgrep'].forEach((k, i) => r.style.setProperty(k, prev[i])); };
  }, [on]);
}
