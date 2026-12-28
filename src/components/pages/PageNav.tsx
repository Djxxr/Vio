import { useEffect, useState } from 'react';
import { useT, useUiLocale } from '../../i18n';
import { useStore } from '../../store';
import { LIBRARY, SETTINGS, openPage, type LibraryId, type PageId } from './nav';

/** Numbers next to the library entries. Passwords stay without one: the vault may be locked. */
function useLibraryCounts(on: boolean): Partial<Record<LibraryId, string>> {
  const t = useT();
  const locale = useUiLocale();
  const bookmarks = useStore((s) => s.bookmarks.length);
  const [history, setHistory] = useState(0);
  const [running, setRunning] = useState(0);
  const [extensions, setExtensions] = useState(0);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    const readHistory = () =>
      void window.shell?.historyStatus?.().then((s) => {
        if (alive && typeof s?.count === 'number') setHistory(s.count);
      });
    const readExtensions = () =>
      void window.shell?.extensionsList?.().then((r) => {
        if (alive && Array.isArray(r?.extensions)) setExtensions(r.extensions.length);
      });
    const setDownloads = (list: unknown) => {
      if (!alive || !Array.isArray(list)) return;
      const rows = list as { state?: string; tor?: boolean }[];
      setRunning(
        rows.filter((r) => !r.tor && (r.state === 'progressing' || r.state === 'paused')).length,
      );
    };
    readHistory();
    readExtensions();
    void window.shell?.downloadsList?.().then(setDownloads);
    const timer = window.setInterval(readHistory, 5000);
    const offDownloads = window.shell?.onDownloadsChanged?.(setDownloads);
    const offExtensions = window.shell?.onExtensionsChanged?.(readExtensions);
    return () => {
      alive = false;
      window.clearInterval(timer);
      offDownloads?.();
      offExtensions?.();
    };
  }, [on]);

  const n = (v: number) => (v ? v.toLocaleString(locale === 'en' ? 'en-US' : 'pl-PL') : '');
  return {
    bookmarks: n(bookmarks),
    history: n(history),
    downloads: running ? t('internal.dlRunning', { n: running }) : '',
    extensions: n(extensions),
  };
}

export function PageNav({ active, tor = false }: { active: PageId | null; tor?: boolean }) {
  const t = useT();
  const counts = useLibraryCounts(!tor);
  // In a Tor window only the vault makes sense from the library: the rest is the normal profile.
  const library = tor ? LIBRARY.filter((x) => !x.url) : LIBRARY;
  const item = (id: PageId, label: string, count?: string) => (
    <button
      key={id}
      type="button"
      className={`pg-nav-item${active === id ? ' on' : ''}`}
      aria-current={active === id ? 'page' : undefined}
      onClick={() => openPage(id)}
    >
      <span>{t(label)}</span>
      {count ? <span className="pg-nav-count">{count}</span> : null}
    </button>
  );
  return (
    <nav className="pg-nav" aria-label={t('internal.libraryNav')}>
      <h2>{t('internal.library')}</h2>
      <div className="pg-nav-group">
        {library.map((x) => item(x.id, x.label, tor ? '' : counts[x.id]))}
      </div>
      <h2>{t('settings.brand')}</h2>
      <div className="pg-nav-group">{SETTINGS.map((x) => item(x.id, x.label))}</div>
    </nav>
  );
}
