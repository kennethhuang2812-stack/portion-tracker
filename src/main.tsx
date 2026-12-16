import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((e) => console.warn('SW registration failed', e));
  });
}

// Keep sheets (and their Save buttons) above the iPhone keyboard.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    const root = document.documentElement.style;
    if (kb > 80) { root.setProperty('--kb', `${kb}px`); root.setProperty('--vvh', `${vv.height}px`); }
    else { root.removeProperty('--kb'); root.removeProperty('--vvh'); }
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}
