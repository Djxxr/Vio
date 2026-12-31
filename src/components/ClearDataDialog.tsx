import { useState } from 'react';
import { useT } from '../i18n';
import { useModal } from '../hooks/useModal';
import { Dropdown } from './ui/Dropdown';
import { toast } from '../lib/toast';

type ClearDataRange = 'hour' | 'day' | 'week' | 'all';
type Part = 'history' | 'cache' | 'sites';

export function ClearDataDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [range, setRange] = useState<ClearDataRange>('hour');
  const [parts, setParts] = useState<Record<Part, boolean>>({
    history: true,
    cache: false,
    sites: false,
  });
  const [busy, setBusy] = useState(false);
  const box = useModal(() => !busy && onClose());

  const ranges: { id: ClearDataRange; label: string }[] = [
    { id: 'hour', label: t('dialogs.clearDataRangeHour') },
    { id: 'day', label: t('dialogs.clearDataRangeDay') },
    { id: 'week', label: t('dialogs.clearDataRangeWeek') },
    { id: 'all', label: t('dialogs.clearDataRangeAll') },
  ];
  const rows: { id: Part; label: string; hint?: string }[] = [
    { id: 'history', label: t('dialogs.clearDataHistory') },
    { id: 'cache', label: t('dialogs.clearDataCache'), hint: t('dialogs.clearDataCacheHint') },
    { id: 'sites', label: t('dialogs.clearDataSites'), hint: t('dialogs.clearDataSitesHint') },
  ];

  const runClear = async () => {
    setBusy(true);
    try {
      if (parts.history) await window.shell?.historyClear?.({ range });
      if (parts.sites) await window.shell?.clearSiteData?.();
      if (parts.cache) await window.shell?.perfClearCache?.();
      toast(t('toast.browsingCleared'), { id: 'browsing-cleared' });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="clear-data-backdrop" role="presentation" onMouseDown={() => !busy && onClose()}>
      <div
        className="clear-data-dialog"
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="clear-data-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="clear-data-title">{t('dialogs.clearData')}</h2>
        <div className="clear-data-parts">
          {rows.map(({ id, label, hint }) => (
            <div key={id} className="clear-data-part">
              <label>
                <input
                  type="checkbox"
                  checked={parts[id]}
                  onChange={(e) => setParts({ ...parts, [id]: e.target.checked })}
                />
                <span>
                  {label}
                  {hint && <em>{hint}</em>}
                </span>
              </label>
              {id === 'history' && parts.history && (
                <Dropdown
                  value={range}
                  options={ranges}
                  onChange={(next) => setRange(next as ClearDataRange)}
                  aria-label={t('dialogs.clearDataRangeAria')}
                />
              )}
            </div>
          ))}
        </div>
        <div className="clear-data-actions">
          <button type="button" className="pg-btn" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="pg-btn danger"
            disabled={busy || !Object.values(parts).some(Boolean)}
            onClick={() => void runClear()}
          >
            {t('dialogs.clearDataConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
