import { useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';
import { SETTINGS_URL } from '../../store/constants';
import { useUpdate } from './useUpdate';

/** Asks before anything is downloaded, and again before the restart. */
export function UpdateBar() {
  const t = useT();
  const { status, version, percent, skipped, flatpak } = useUpdate();
  const [closed, setClosed] = useState('');
  // Settings, About shows the same question.
  const inSettings = useStore(
    (s) => s.tabs.find((tab) => tab.id === s.activeId)?.url === SETTINGS_URL,
  );

  const asking = status === 'available' && !skipped;
  if (getWindowMode() !== 'normal' || closed === status || inSettings) return null;
  if (!asking && status !== 'downloading' && status !== 'downloaded') return null;

  const install = async () => {
    const r = await window.shell?.updateInstall?.();
    if (!r?.ok) toast(r?.error || t('settings.advanced.updateInstallFail'), { duration: 15000 });
  };
  const download = async () => {
    const r = await window.shell?.updateDownload?.();
    if (!r?.ok) toast(t('update.failed'), { duration: 6000 });
  };

  const text = asking
    ? t('update.ask', { v: version ?? '' })
    : status === 'downloading'
      ? t('update.downloading', { n: Math.round(percent ?? 0) })
      : flatpak
        ? t('update.readyFlatpak')
        : t('update.ready');

  return (
    <div className="pw-save-bar update-bar" role="region" aria-label={t('update.title')}>
      <ArrowDownToLine size={15} strokeWidth={1.75} aria-hidden />
      <span className="pw-save-text">
        {text}
        {status === 'downloading' && (
          <span className="update-bar-progress" aria-hidden>
            <i style={{ transform: `scaleX(${(percent ?? 0) / 100})` }} />
          </span>
        )}
      </span>
      <div className="pw-save-actions">
        {asking && (
          <button type="button" className="sbtn primary" onClick={() => void download()}>
            {t('update.yes')}
          </button>
        )}
        {status === 'downloaded' && (
          <button type="button" className="sbtn primary" onClick={() => void install()}>
            {flatpak ? t('update.open') : t('update.restart')}
          </button>
        )}
        <button type="button" className="sbtn ghost" onClick={() => setClosed(status)}>
          {status === 'downloading' ? t('update.hide') : t('update.later')}
        </button>
        {asking && version && (
          <button
            type="button"
            className="sbtn ghost"
            onClick={() => void window.shell?.updateSkip?.(version)}
          >
            {t('update.skip')}
          </button>
        )}
      </div>
    </div>
  );
}
