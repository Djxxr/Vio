import { useEffect, useState, type CSSProperties } from 'react';
import { useT, useUiLocale } from '../../i18n';
import { useStore } from '../../store';
import { sentenceCase } from '../../lib/dates';
import { homeBgCssUrl } from '../../lib/homeBg';
import { SideAppIcon } from '../SideAppIcon';

export type LookPart = 'window' | 'bookmarks' | 'sidebar' | 'background' | 'accent' | 'menu';

/** Vio in small, drawn with the settings of now. A click on a part leads to what changes it. */
export function LookPreview({
  menu,
  onPart,
  onUndo,
}: {
  /** Shows a menu over the page, where the glass is seen. */
  menu: boolean;
  onPart: (part: LookPart) => void;
  onUndo?: () => void;
}) {
  const t = useT();
  const locale = useUiLocale() === 'en' ? 'en-US' : 'pl-PL';
  const s = useStore((st) => st.settings);
  const sideApps = useStore((st) => st.sideApps);
  const [now, setNow] = useState(() => new Date());
  const [over, setOver] = useState<LookPart | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const image = s.bgStyle === 'custom' ? homeBgCssUrl(s.homeBgImage) : null;
  const part = (id: LookPart, className: string) => ({
    type: 'button' as const,
    className: `lw-part ${className}`,
    'aria-label': t(`look.part.${id}`),
    onClick: () => onPart(id),
    onPointerEnter: () => setOver(id),
    onPointerLeave: () => setOver(null),
    onFocus: () => setOver(id),
    onBlur: () => setOver(null),
  });

  return (
    <figure className="look-preview" data-settings-static="">
      <div
        className={`lw look-bg bg-${image ? 'solid' : s.bgStyle === 'custom' ? 'soft' : s.bgStyle}${
          s.uiDensity === 'compact' ? ' compact' : ''
        }`}
      >
        <button {...part('window', 'lw-top')}>
          <span className="lw-tabs">
            <i className="on" />
            <i />
            <i />
          </span>
          <span className="lw-tools">
            <i className="lw-dot" />
            <i className="lw-dot" />
            <i className="lw-omni" />
            <i className="lw-dot" />
          </span>
        </button>
        {s.bookmarksBarMode !== 'never' ? (
          <button {...part('bookmarks', 'lw-marks')}>
            <i />
            <i />
            <i />
            <i />
          </button>
        ) : null}
        <div className="lw-body">
          <button
            {...part('background', 'lw-back')}
            style={image ? ({ '--dim': `${s.homeBgDim}%` } as CSSProperties) : undefined}
          >
            {image ? (
              <span
                className="lw-image"
                style={
                  {
                    backgroundImage: `url("${image}")`,
                    // The preview is a quarter of the window, so is the blur.
                    filter: s.homeBgBlur ? `blur(${s.homeBgBlur / 4}px)` : undefined,
                    '--fit': s.homeBgFit,
                    '--zoom': s.homeBgZoom / 100,
                  } as CSSProperties
                }
              />
            ) : null}
          </button>
          {s.sidebarMode !== 'off' ? (
            <button {...part('sidebar', `lw-side${s.sidebarMode === 'auto' ? ' auto' : ''}`)}>
              {sideApps.slice(0, 5).map((app) => (
                <SideAppIcon key={app.id} app={app} size={14} />
              ))}
            </button>
          ) : null}
          <div className="lw-home" style={s.homeTextColor ? { color: s.homeTextColor } : undefined}>
            {s.homeShowClock ? (
              <strong className={`lw-clock-${s.homeClockStyle}`}>
                {now.toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: !s.clock24h,
                })}
              </strong>
            ) : null}
            {s.homeShowDate ? (
              <span className="lw-date">
                {sentenceCase(
                  now.toLocaleDateString(locale, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  }),
                )}
              </span>
            ) : null}
            <button {...part('accent', 'lw-search')}>
              <i />
            </button>
            {s.homeShowApps ? (
              <span className="lw-apps">
                <i />
                <i />
                <i />
                <i />
              </span>
            ) : null}
          </div>
          {menu ? (
            <button {...part('menu', `lw-menu${s.uiGlass ? ' glass' : ''}`)}>
              <i />
              <i />
              <i className="on" />
              <i />
            </button>
          ) : null}
        </div>
      </div>
      <figcaption>
        <span>{t(over ? `look.part.${over}` : 'look.previewNote')}</span>
        {onUndo ? (
          <button type="button" className="look-btn" onClick={onUndo}>
            {t('look.undo')}
          </button>
        ) : null}
      </figcaption>
    </figure>
  );
}
