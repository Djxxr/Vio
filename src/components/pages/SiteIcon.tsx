import { useEffect, useState } from 'react';
import { SiteGlyph } from '../SiteGlyph';

/** Icons already read in this window; the disk cache behind them lives in the main process. */
const known = new Map<string, string>();
/** A miss is asked for again after a while: the icon may have been fetched since. */
const missedAt = new Map<string, number>();
const RETRY_MS = 60_000;

export function SiteIcon({ url, label }: { url: string; label: string }) {
  const [src, setSrc] = useState<string | null>(() => known.get(url) ?? null);
  useEffect(() => {
    let alive = true;
    const hit = known.get(url);
    setSrc(hit ?? null);
    if (hit || Date.now() - (missedAt.get(url) ?? 0) < RETRY_MS) return;
    void window.shell
      ?.faviconCacheGet?.(url)
      .then((data) => {
        if (typeof data !== 'string' || !data.startsWith('data:')) {
          missedAt.set(url, Date.now());
          return;
        }
        known.set(url, data);
        if (alive) setSrc(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);
  return (
    <span className={`pg-fav${src ? '' : ' letter'}`} aria-hidden>
      {src ? <img src={src} alt="" /> : <SiteGlyph url={url} label={label} size={12} />}
    </span>
  );
}
