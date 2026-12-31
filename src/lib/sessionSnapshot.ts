import { savedTabHistory } from './tabSessionHistory';
import { HOME_URL } from '../store/constants';
import { isTorTab, type ClosedTab, type Split, type Tab, type TabGroup } from '../store';

export function buildSessionSnapshot(
  tabs: Tab[],
  activeId: string,
  closedTabs: ClosedTab[],
  groups: TabGroup[] = [],
  splits: Split[] = [],
) {
  const normal = tabs.filter((t) => !isTorTab(t));
  const kept = groups.filter((g) => !g.byExtension);
  const active = normal.some((t) => t.id === activeId)
    ? activeId
    : normal.find((t) => t.pinned)?.id || normal[0]?.id || null;

  return {
    activeId: active,
    tabs: normal.map((t, index) => ({
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      pinned: Boolean(t.pinned),
      ...(t.second ? { second: true } : {}),
      ...(t.groupId && !t.pinned && !groups.some((g) => g.byExtension && g.id === t.groupId)
        ? { groupId: t.groupId }
        : {}),
      index,
      navHistory: savedTabHistory(t.id) || t.navHistory || null,
    })),
    groups: kept
      .filter((g) => normal.some((t) => t.groupId === g.id))
      .map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: Boolean(g.collapsed) })),
    splits: splits.filter((x) => [x.left, x.right].every((id) => normal.some((t) => t.id === id))),
    closedTabs: closedTabs
      .filter((c) => c && !/\.onion\b/i.test(c.url || '') && c.url !== 'about:tor')
      .slice(0, 25),
  };
}

type Snapshot = ReturnType<typeof buildSessionSnapshot>;
type Saved = {
  tabs: unknown[];
  groups?: unknown[];
  splits?: unknown[];
  closedTabs?: unknown[];
};

/**
 * What goes to disk while Vio still asks about the tabs of last time: those, and after them the pages opened
 * since. Without an answer nothing of either is lost.
 */
export function withPagesSince<T extends Saved>(saved: T, now: Snapshot) {
  const pages = now.tabs.filter((t) => t.url !== HOME_URL);
  if (!pages.length) return null;
  return {
    ...saved,
    tabs: [...saved.tabs, ...pages.map((t, i) => ({ ...t, index: saved.tabs.length + i }))],
    groups: [...(saved.groups || []), ...now.groups],
    splits: [...(saved.splits || []), ...now.splits],
    closedTabs: [...now.closedTabs, ...(saved.closedTabs || [])].slice(0, 25),
  };
}
