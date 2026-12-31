import { useEffect, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { useT } from '../../i18n';

type Hidden = { selector: string; label: string };

/** What the user hid on this site, with a way back. */
export function HiddenList({ webContentsId }: { webContentsId?: number }) {
  const t = useT();
  const [items, setItems] = useState<Hidden[]>([]);

  useEffect(() => {
    if (webContentsId == null) return setItems([]);
    let here = true;
    void window.shell?.hideList?.(webContentsId).then((list) => here && setItems(list ?? []));
    return () => {
      here = false;
    };
  }, [webContentsId]);

  if (webContentsId == null || !items.length) return null;
  const back = (selector?: string) =>
    void window.shell?.hideRemove?.(webContentsId, selector).then((list) => setItems(list ?? []));
  return (
    <div className="shield-hidden">
      <em>{t('hide.list')}</em>
      <ul>
        {items.map((x) => (
          <li key={x.selector}>
            <span title={x.selector}>{x.label || x.selector}</span>
            <button
              type="button"
              className="icon-btn sm"
              title={t('hide.back')}
              aria-label={`${t('hide.back')}: ${x.label || x.selector}`}
              onClick={() => back(x.selector)}
            >
              <Undo2 size={14} strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>
      {items.length > 1 && (
        <button type="button" className="sbtn text" onClick={() => back()}>
          {t('hide.backAll')}
        </button>
      )}
    </div>
  );
}
