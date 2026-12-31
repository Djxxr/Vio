import { useState } from 'react';
import { MousePointerClick, Pause } from 'lucide-react';
import { useT } from '../../i18n';
import { useStore } from '../../store';

/** Shown while an extension drives the page in front, so that it never happens unseen. */
export function DrivenPageBar({ webContentsId }: { webContentsId?: number }) {
  const t = useT();
  const page = useStore((s) => (webContentsId ? s.drivenPages[webContentsId] : undefined));
  const [hidden, setHidden] = useState<number | null>(null);
  if (!webContentsId || !page) return null;
  const { names, paused } = page;
  const hold = (on: boolean) => void window.shell?.extensionsGuardPause?.(webContentsId, on);
  const Icon = paused ? Pause : MousePointerClick;
  return (
    <>
      <div className={`driven-frame${paused ? ' is-paused' : ''}`} aria-hidden />
      {hidden !== webContentsId && (
        <div className="pw-save-bar driven-bar" role="status">
          <Icon size={15} strokeWidth={1.75} aria-hidden />
          <span className="pw-save-text">
            {t(paused ? 'internal.drivenPaused' : 'internal.drivenTab', { name: names.join(', ') })}
          </span>
          <div className="pw-save-actions">
            <button type="button" className="sbtn" onClick={() => hold(!paused)}>
              {t(paused ? 'internal.drivenResume' : 'internal.drivenStop')}
            </button>
            {paused ? (
              <button
                type="button"
                className="sbtn ghost"
                onClick={() => void window.shell?.extensionsStopDebug?.(webContentsId)}
              >
                {t('internal.drivenEnd')}
              </button>
            ) : (
              <button type="button" className="sbtn ghost" onClick={() => setHidden(webContentsId)}>
                {t('internal.drivenHide')}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
