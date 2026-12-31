import type { Tab } from '../../store';

/** Signing in through another site and coming back must not count as leaving. */
export const LEFT_MS = 10 * 60_000;

type Seen = { origins: Set<string>; at: number };
type Page = Pick<Tab, 'id' | 'url' | 'mode'>;

const ofSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/** Remembers which of the chosen sites each tab has shown. */
export function createOpenSites(now = () => Date.now()) {
  const seen = new Map<string, Map<string, Seen>>();

  /** The chosen sites that are open, and in how long one of them stops being open by itself. */
  function look(sites: string[], tabs: Page[]) {
    const time = now();
    const alive = new Set(tabs.map((t) => t.id));
    for (const id of seen.keys()) if (!alive.has(id)) seen.delete(id);
    const open = new Map<string, Set<string>>();
    let next = Infinity;
    for (const { id, url, mode } of tabs) {
      if (mode === 'tor' || mode === 'private') continue;
      const page = /^https?:/i.test(url) && URL.canParse(url) ? new URL(url) : null;
      const here = page && sites.find((s) => ofSite(page.hostname, s));
      if (page && here) {
        if (!seen.has(id)) seen.set(id, new Map());
        const mine = seen.get(id)!;
        const origins = mine.get(here)?.origins ?? new Set<string>();
        mine.set(here, { origins: origins.add(page.origin), at: time });
      }
      for (const [site, one] of seen.get(id) ?? []) {
        const left = one.at + LEFT_MS - time;
        if (!sites.includes(site) || (site !== here && left <= 0)) {
          seen.get(id)?.delete(site);
          continue;
        }
        if (site !== here) next = Math.min(next, left);
        open.set(site, new Set([...(open.get(site) ?? []), ...one.origins]));
      }
    }
    return {
      open: [...open].map(([site, origins]): [string, string[]] => [site, [...origins].sort()]),
      next,
    };
  }
  return { look };
}
