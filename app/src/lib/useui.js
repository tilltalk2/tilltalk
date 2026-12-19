import { useEffect, useState } from 'react';
import { isSimple } from './uimode.js';
export function useSimple() {
  const [s, setS] = useState(isSimple());
  useEffect(() => { const f = () => setS(isSimple()); window.addEventListener('tt-ui', f); return () => window.removeEventListener('tt-ui', f); }, []);
  return s;
}
