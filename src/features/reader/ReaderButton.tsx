import { useEffect } from 'react';
import { BookOpen } from 'lucide-react';
import { useT } from '../../i18n';
import { lookForArticle, toggleReader, useReader } from './state';

/** In the address bar, only where there is an article to read. */
export function ReaderButton({
  tabId,
  url,
  loading,
}: {
  tabId: string;
  url: string;
  loading: boolean;
}) {
  const t = useT();
  const readable = useReader((s) => s.readable[tabId] === url);
  const open = useReader((s) => Boolean(s.open[tabId]));

  useEffect(() => {
    if (loading || !/^https?:/i.test(url)) return;
    // After the page has settled: it must not compete with its own scripts.
    const timer = setTimeout(() => void lookForArticle(tabId, url), 900);
    return () => clearTimeout(timer);
  }, [tabId, url, loading]);

  if (!readable && !open) return null;
  return (
    <button
      type="button"
      className={`icon-btn reader-btn ${open ? 'on' : ''}`}
      title={t(open ? 'reader.close' : 'reader.open')}
      aria-label={t(open ? 'reader.close' : 'reader.open')}
      aria-pressed={open}
      onClick={() => void toggleReader(tabId)}
    >
      <BookOpen size={16} strokeWidth={1.75} />
    </button>
  );
}
