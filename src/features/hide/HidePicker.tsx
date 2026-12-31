import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Minus, Plus } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';

/** "Hide this element" from the menu of a page: the frame is on the page, the buttons are here. */
export function HidePicker() {
  const t = useT();
  const activeId = useStore((s) => s.activeId);
  const [page, setPage] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setPage((id) => {
      if (id != null) void window.shell?.hideSteer?.(id, 'stop');
      return null;
    });
  }, []);

  useEffect(
    () =>
      window.shell?.onHideElement?.(({ webContentsId, x, y }) => {
        void window.shell?.hideSteer?.(webContentsId, 'start', { x, y }).then((ok) => {
          if (ok) setPage(webContentsId);
          else toast(t('hide.nothing'));
        });
      }),
    [t],
  );
  // Another tab, another page: the frame must not stay on the one left behind.
  useEffect(() => close, [activeId, close]);
  useEffect(() => {
    if (page != null) box.current?.focus();
  }, [page]);

  if (page == null) return null;
  const steer = (action: 'bigger' | 'smaller') => void window.shell?.hideSteer?.(page, action);
  const hide = async () => {
    setPage(null);
    const selector = await window.shell?.hideTake?.(page);
    if (!selector) {
      void window.shell?.hideSteer?.(page, 'stop');
      toast(t('hide.nothing'));
      return;
    }
    toast(t(getWindowMode() === 'normal' ? 'hide.done' : 'hide.doneForNow'), {
      id: 'hide',
      duration: 8000,
      action: { label: t('hide.undo'), run: () => void window.shell?.hideRemove?.(page, selector) },
    });
  };

  return (
    <div
      ref={box}
      className="hide-bar"
      role="dialog"
      aria-label={t('hide.title')}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowUp' || e.key === '+') steer('bigger');
        else if (e.key === 'ArrowDown' || e.key === '-') steer('smaller');
        else if (e.key === 'Enter' && e.target === e.currentTarget) void hide();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <EyeOff size={15} strokeWidth={1.75} aria-hidden />
      <span>{t('hide.hint')}</span>
      <button
        type="button"
        className="icon-btn"
        title={t('hide.smaller')}
        aria-label={t('hide.smaller')}
        onClick={() => steer('smaller')}
      >
        <Minus size={15} />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t('hide.bigger')}
        aria-label={t('hide.bigger')}
        onClick={() => steer('bigger')}
      >
        <Plus size={15} />
      </button>
      <button type="button" className="sbtn ghost" onClick={close}>
        {t('common.cancel')}
      </button>
      <button type="button" className="sbtn primary" onClick={() => void hide()}>
        {t('hide.yes')}
      </button>
    </div>
  );
}
