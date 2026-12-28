import { useEffect, useState } from 'react';
import { useT, useUiLocale } from '../../i18n';
import { useStore } from '../../store';
import { sentenceCase } from '../../lib/dates';

/**
 * A small Vio window drawn with the live theme variables: it follows the theme, accent,
 * density, bookmarks bar and sidebar the moment they change.
 */
export function LookPreview() {
  const t = useT();
  const locale = useUiLocale() === 'en' ? 'en-US' : 'pl-PL';
  const compact = useStore((s) => s.settings.uiDensity === 'compact');
  const bar = useStore((s) => (s.settings.bookmarksBarMode ?? 'never') !== 'never');
  const side = useStore((s) => s.settings.showSidebar);
  const clock24h = useStore((s) => s.settings.clock24h);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <figure className="look-preview" data-settings-static="">
      <div className={`lp-win${compact ? ' compact' : ''}`} aria-hidden>
        <div className="lp-top">
          <div className="lp-tabs">
            <span className="on" />
            <span />
          </div>
          <div className="lp-omni" />
        </div>
        {bar ? (
          <div className="lp-bookmarks">
            <i />
            <i />
            <i />
          </div>
        ) : null}
        <div className="lp-body">
          {side ? (
            <div className="lp-side">
              <i />
              <i />
              <i />
            </div>
          ) : null}
          <div className="lp-home">
            <strong>
              {now.toLocaleTimeString(locale, {
                hour: '2-digit',
                minute: '2-digit',
                hour12: !clock24h,
              })}
            </strong>
            <span>
              {sentenceCase(
                now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
              )}
            </span>
            <div className="lp-search">
              <i />
            </div>
          </div>
        </div>
      </div>
      <figcaption>{t('settings.look.previewNote')}</figcaption>
    </figure>
  );
}
