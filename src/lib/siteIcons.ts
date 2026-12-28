import { useEffect, useState, useSyncExternalStore } from 'react';

const known = new Map<string, string>();
/** A miss is asked for again after a while: the icon may have been fetched since. */
const missedAt = new Map<string, number>();
const RETRY_MS = 60_000;

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** New icons are in the cache (import): every icon on the screen is read again. */
export function forgetSiteIcons() {
  known.clear();
  missedAt.clear();
  version += 1;
  for (const fn of listeners) fn();
}

/** The icon of a page as a data address, or null when Vio has none. */
export function useSiteIcon(url: string): string | null {
  const round = useSyncExternalStore(subscribe, () => version);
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
  }, [url, round]);
  return src;
}
