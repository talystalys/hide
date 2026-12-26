import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import { mountHideApp } from './app';

const root = document.getElementById('app');
if (!root) {
  throw new Error('App root element missing.');
}

const app = mountHideApp(root);

window.addEventListener('pagehide', () => {
  app.destroy();
});

if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((registration) => registration.update())
      .catch(() => {
        // Offline caching is optional; app functions normally without it.
      });
  });
}
