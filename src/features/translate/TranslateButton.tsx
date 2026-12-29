import { useEffect, useRef, useState } from 'react';
import { Languages } from 'lucide-react';
import { useT } from '../../i18n';
import { getUiLocale } from '../../i18n/core';
import { useStore } from '../../store';
import { canTranslate, translatedUrl } from '../../lib/translatePage';
import {
  cancelLanguage,
  forgetPageLanguage,
  showOriginal,
  startTranslation,
  usePageLanguage,
  wantsTranslation,
} from './state';

const nameOf = (code: string) => {
  try {
    return new Intl.DisplayNames([getUiLocale()], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
};
const megabytes = (bytes = 0) => Math.max(1, Math.round(bytes / 1e6));

export function TranslateButton({ tabId, isPrivate }: { tabId: string; isPrivate: boolean }) {
  const t = useT();
  const page = usePageLanguage(tabId);
  const always = useStore((s) => s.settings.translateAlways);
  const never = useStore((s) => s.settings.translateNever);
  const patchSettings = useStore((s) => s.patchSettings);
  const newTab = useStore((s) => s.newTab);
  const url = useStore((s) => s.tabs.find((x) => x.id === tabId)?.url ?? '');
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (page && wantsTranslation(tabId, page)) startTranslation(tabId);
  }, [tabId, page, always]);

  const done = page?.state === 'on';
  useEffect(() => setOpen(false), [tabId, done]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // A click into the page never reaches this window.
    const onBlur = () => setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [open]);

  if (!page) return null;
  const { state } = page;
  const pair = t('translate.pair', { from: nameOf(page.from), to: nameOf(page.to) });

  return (
    <div className="omnibox-bookmark-wrap" ref={wrap}>
      <button
        type="button"
        className={`icon-btn translate-btn ${state === 'on' ? 'on' : ''}`}
        title={state === 'on' ? t('translate.on', { pair }) : t('translate.offer', { pair })}
        aria-label={t('translate.title')}
        aria-expanded={open}
        onClick={() => {
          if (state === 'offer' && !page.bytes) startTranslation(tabId);
          else setOpen((v) => !v);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
      >
        <Languages size={16} strokeWidth={1.75} />
      </button>
      {open && (
        <div
          className="bookmark-popover translate-pop"
          role="dialog"
          aria-label={t('translate.title')}
        >
          <h2>{pair}</h2>
          {state === 'downloading' ? (
            <>
              <progress max={page.total || 1} value={page.done || 0} />
              <p className="bookmark-pop-hint muted">
                {t('translate.downloading', {
                  done: megabytes(page.done),
                  total: megabytes(page.total),
                })}
              </p>
            </>
          ) : (
            <p className="bookmark-pop-hint muted">
              {state === 'error'
                ? t('translate.failed')
                : page.bytes
                  ? t('translate.first', { size: megabytes(page.bytes) })
                  : t('translate.local')}
            </p>
          )}
          <div className="bookmark-pop-actions">
            {state === 'downloading' ? (
              <button type="button" className="sbtn" onClick={() => cancelLanguage(tabId)}>
                {t('translate.cancel')}
              </button>
            ) : state === 'on' ? (
              <button
                type="button"
                className="sbtn primary"
                onClick={() => {
                  showOriginal(tabId);
                  setOpen(false);
                }}
              >
                {t('translate.original')}
              </button>
            ) : (
              <button
                type="button"
                className="sbtn primary"
                onClick={() => {
                  startTranslation(tabId);
                  if (!page.bytes) setOpen(false);
                }}
              >
                {state === 'error'
                  ? t('translate.again')
                  : page.bytes
                    ? t('translate.download')
                    : t('translate.run')}
              </button>
            )}
          </div>
          {!isPrivate && (
            <div className="translate-more">
              <label>
                <input
                  type="checkbox"
                  checked={always.includes(page.from)}
                  onChange={(e) =>
                    patchSettings({
                      translateAlways: e.target.checked
                        ? [...always, page.from]
                        : always.filter((x) => x !== page.from),
                    })
                  }
                />
                {t('translate.always', { lang: nameOf(page.from) })}
              </label>
              <button
                type="button"
                onClick={() => {
                  patchSettings({ translateNever: [...never, page.host] });
                  if (state === 'on') showOriginal(tabId);
                  forgetPageLanguage(tabId);
                }}
              >
                {t('translate.never')}
              </button>
              {canTranslate(url) && (
                <button
                  type="button"
                  title={t('translate.googleHint')}
                  onClick={() => {
                    setOpen(false);
                    newTab(translatedUrl(url, page.to), { besideId: tabId });
                  }}
                >
                  {t('translate.google')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
