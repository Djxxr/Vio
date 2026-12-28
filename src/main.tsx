import { createRoot } from 'react-dom/client';
import { App } from './App';
/** First-paint fonts + chrome (home / omnibox / widgets). */
import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import './styles.css';
import './styles/scrollbars.css';
import './styles/motion.css';
import './styles/personalize.css';
import './styles/ui.css';
import './styles/chrome-layout.css';
import './styles/widgets.css';
import './styles/visual-refresh.css';
import './styles/sidebar.css';
import './styles/search.css';
import './styles/tabstrip.css';
import './styles/refresh.css';
import './styles/pages.css';

/** Secondary surfaces — load after first paint (settings, vault, Tor, about pages…). */
function loadDeferredStyles() {
  void import('@fontsource/jetbrains-mono/400.css');
  void import('@fontsource/jetbrains-mono/500.css');
  void import('./styles/passwords.css');
  void import('./styles/resources.css');
  void import('./styles/permissions.css');
  void import('./styles/extensions-menu.css');
  void import('./styles/chrome-flyouts.css');
  void import('./styles/tor.css');
  void import('./styles/privacy-extra.css');
  void import('./styles/chrome-pages.css');
  void import('./styles/settings.css');
}
requestAnimationFrame(() => {
  requestAnimationFrame(loadDeferredStyles);
});

createRoot(document.getElementById('root')!).render(<App />);
