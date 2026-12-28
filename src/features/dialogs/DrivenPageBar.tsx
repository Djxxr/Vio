import { useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import { useT } from '../../i18n';
import { useStore } from '../../store';

/** Shown while an extension drives the page in front, so that it never happens unseen. */
export function DrivenPageBar({ webContentsId }: { webContentsId?: number }) {
  const t = useT();
  const names = useStore((s) => (webContentsId ? s.drivenPages[webContentsId] : undefined));
  const [hidden, setHidden] = useState<number | null>(null);
  if (!webContentsId || !names?.length || hidden === webContentsId) return null;
  return (
    <div className="pw-save-bar driven-bar" role="status">
      <MousePointerClick size={15} strokeWidth={1.75} aria-hidden />
      <span className="pw-save-text">{t('internal.drivenTab', { name: names.join(', ') })}</span>
      <div className="pw-save-actions">
        <button
          type="button"
          className="sbtn"
          onClick={() => void window.shell?.extensionsStopDebug?.(webContentsId)}
        >
          {t('internal.drivenStop')}
        </button>
        <button type="button" className="sbtn ghost" onClick={() => setHidden(webContentsId)}>
          {t('internal.drivenHide')}
        </button>
      </div>
    </div>
  );
}
