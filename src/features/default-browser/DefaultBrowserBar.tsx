import { useState } from 'react';
import { Globe } from 'lucide-react';
import { useT } from '../../i18n';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';
import { SETTINGS_URL } from '../../store/constants';
import { useDefaultBrowser } from './useDefaultBrowser';

const KEY = 'vio-default-browser-ask';
const WEEK = 7 * 24 * 3600 * 1000;

function mayAsk() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved !== 'never' && Date.now() > Number(saved || 0);
  } catch {
    return false;
  }
}

export function DefaultBrowserBar() {
  const t = useT();
  const { isDefault, makeDefault } = useDefaultBrowser();
  const [open, setOpen] = useState(mayAsk);
  const onboarded = useStore((s) => s.settings.onboardingDone !== false);
  const inSettings = useStore(
    (s) => s.tabs.find((tab) => tab.id === s.activeId)?.url === SETTINGS_URL,
  );
  if (!open || isDefault !== false || !onboarded || inSettings) return null;
  if (getWindowMode() !== 'normal') return null;

  const close = (saved: string) => {
    try {
      localStorage.setItem(KEY, saved);
    } catch {}
    setOpen(false);
  };
  const later = () => close(String(Date.now() + WEEK));

  return (
    <div className="pw-save-bar update-bar" role="region" aria-label={t('defaultBrowser.title')}>
      <Globe size={15} strokeWidth={1.75} aria-hidden />
      <span className="pw-save-text">{t('defaultBrowser.ask')}</span>
      <div className="pw-save-actions">
        <button
          type="button"
          className="sbtn primary"
          onClick={() => {
            later();
            void makeDefault();
          }}
        >
          {t('defaultBrowser.set')}
        </button>
        <button type="button" className="sbtn ghost" onClick={later}>
          {t('update.later')}
        </button>
        <button type="button" className="sbtn ghost" onClick={() => close('never')}>
          {t('defaultBrowser.never')}
        </button>
      </div>
    </div>
  );
}
