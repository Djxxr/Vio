import { clampRatio, isTabGroupColor, useStore, type Tab, type TabGroup } from '../store';

export type SavedSession = NonNullable<
  Awaited<ReturnType<NonNullable<Window['shell']>['sessionLoad']>>
>;

function tabsFromSaved(saved: SavedSession, opts?: { discardInactive?: boolean }) {
  const lazy =
    opts?.discardInactive !== false && useStore.getState().settings.perfLazyTabs !== false;
  return saved.tabs.map((t) => ({
    id: t.id,
    url: t.url,
    title: t.title,
    favicon: t.favicon,
    pinned: Boolean(t.pinned),
    second: t.second,
    groupId: t.groupId,
    navHistory: t.navHistory || null,
    mode: 'normal' as const,
    discarded: lazy && t.id !== saved.activeId,
  }));
}

/** The answer can take a while, so pages opened since then stay, with their groups. */
export function restoreSession(saved: SavedSession) {
  const groups: TabGroup[] = (saved.groups || [])
    .filter((g) => g && typeof g.id === 'string')
    .map((g) => ({
      id: g.id,
      name: String(g.name || ''),
      color: isTabGroupColor(g.color) ? g.color : 'grey',
      collapsed: Boolean(g.collapsed),
    }));
  const { tabGroups, splits, closedTabs } = useStore.getState();
  useStore.getState().setTabGroups([...groups, ...tabGroups]);
  const st = useStore.getState();
  st.restoreSessionTabs(
    tabsFromSaved(saved),
    saved.activeId,
    [...closedTabs, ...(saved.closedTabs || [])],
    true,
  );
  st.setSplits([
    ...(saved.splits || []).map((x) => ({ ...x, ratio: clampRatio(x.ratio) })),
    ...splits,
  ]);
}

type Boot = Awaited<ReturnType<NonNullable<NonNullable<Window['shell']>['getWindowBoot']>>>;

const lazyTabs = () => useStore.getState().settings.perfLazyTabs !== false;

const pageTab = (page: Partial<Tab> & { url: string }, first: boolean): Tab => ({
  ...page,
  id: Math.random().toString(36).slice(2, 10),
  title: page.title || page.url,
  pinned: Boolean(page.pinned),
  mode: 'normal',
  discarded: lazyTabs() && !first,
  lastActiveAt: Date.now(),
});

/** Puts the tabs of last time in place. Gives them back instead when Vio has to ask about them first. */
function openTabsOfLastTime(
  boot: Boot | undefined,
  dirtyExit: boolean,
  saved: SavedSession | undefined,
): SavedSession | null {
  const { settings, restoreSessionTabs, setClosedTabs, setSessionReady } = useStore.getState();
  const mode = settings.startupMode || 'session';
  const pages = String(settings.startupPages || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (boot?.mode !== 'private' && boot?.mode !== 'tor') {
    if (boot?.recovered?.tabs?.length) {
      restoreSession(boot.recovered);
      return null;
    }
    if (Array.isArray(boot?.restoreTabs) && boot.restoreTabs.length) {
      const tabs = boot.restoreTabs.map((t, i) =>
        pageTab({ ...t, navHistory: (t.navHistory as Tab['navHistory']) || null }, i === 0),
      );
      restoreSessionTabs(tabs, tabs[0].id, []);
      return null;
    }
    // The saved tabs belong to the first window. Another one starts empty, not as its copy.
    if (!boot?.secondary) {
      if (mode === 'session' && saved?.tabs?.length) {
        if (dirtyExit) return saved;
        restoreSession(saved);
        return null;
      }
      if (mode === 'pages' && pages.length) {
        const tabs = pages.map((url, i) => pageTab({ url }, i === 0));
        restoreSessionTabs(tabs, tabs[0].id, saved?.closedTabs || [], true);
        return null;
      }
      if (saved?.closedTabs?.length) setClosedTabs(saved.closedTabs);
    }
  }
  setSessionReady(true);
  return null;
}

/** The links that started Vio, in front of the old tabs. The one that was in front waits for a click. */
function openLinks(urls: string[]) {
  const { activeId, newTab } = useStore.getState();
  for (const url of urls) newTab(url);
  if (lazyTabs())
    useStore.setState((s) => ({
      tabs: s.tabs.map((t) => (t.id === activeId ? { ...t, discarded: true } : t)),
    }));
}

export async function startTabs(): Promise<SavedSession | null> {
  const shell = window.shell;
  const normal = (shell?.windowKind ?? 'normal') === 'normal';
  try {
    const [boot, status, saved, links] = await Promise.all([
      shell?.getWindowBoot?.(),
      normal ? shell?.sessionStatus?.() : undefined,
      normal ? shell?.sessionLoad?.() : undefined,
      normal ? shell?.launchUrls?.() : undefined,
    ]);
    const ask = openTabsOfLastTime(boot, Boolean(status?.dirtyExit), saved ?? undefined);
    if (links?.length) openLinks(links);
    return ask;
  } catch {
    useStore.getState().setSessionReady(true);
    return null;
  }
}

let booted: Promise<SavedSession | null> | null = null;

/**
 * The tabs a window starts with, asked for before the window is drawn: drawn once, with its tabs, and not
 * first empty.
 */
export const sessionBoot = () => (booted ??= startTabs());
