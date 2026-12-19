import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { SessionProvider, ToastHost } from './lib/session.jsx';
import './styles.css';
import { applyTheme, applyBg } from './lib/look.js';

applyTheme(); applyBg();
try { document.documentElement.classList.toggle('simple', (localStorage.getItem('tt_ui') || localStorage.getItem('tt_shop_ui')) === 'simple'); } catch { /* private mode */ }

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <App />
        <ToastHost />
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>
);
