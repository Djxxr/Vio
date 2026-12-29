import type { StateCreator } from 'zustand';
import type { StoreState } from './storeState';
import { partnerOf } from './splits';
import type { Tab } from './types';
import { uid } from './uid';

export const TAB_GROUP_COLORS = ['blue', 'green', 'yellow', 'red', 'purple', 'grey'] as const;
/** Colours of chrome.tabGroups that extensions may ask for besides these. */
export const EXTENSION_GROUP_COLORS = ['pink', 'cyan', 'orange'] as const;
export type TabGroupColor =
  (typeof TAB_GROUP_COLORS)[number] | (typeof EXTENSION_GROUP_COLORS)[number];

export const isTabGroupColor = (c: unknown): c is TabGroupColor =>
  ([...TAB_GROUP_COLORS, ...EXTENSION_GROUP_COLORS] as unknown[]).includes(c);

export type TabGroup = {
  id: string;
  name: string;
  color: TabGroupColor;
  collapsed?: boolean;
  /** Made by an extension for its work: not kept with the session. */
  byExtension?: boolean;
};

export type TabGroupsSlice = {
  /** Tab groups of this window (saved with the session, never in the persisted store). */
  tabGroups: TabGroup[];
  createTabGroup: (
    tabId: string,
    opts?: { id?: string; name?: string; color?: TabGroupColor; byExtension?: boolean },
  ) => string | null;
  addTabToGroup: (tabId: string, groupId: string) => void;
  removeTabFromGroup: (tabId: string) => void;
  updateTabGroup: (groupId: string, patch: Partial<Omit<TabGroup, 'id'>>) => void;
  toggleTabGroupCollapsed: (groupId: string) => void;
  /** Ungroup all tabs of the group (tabs stay open). */
  ungroupTabs: (groupId: string) => void;
  closeTabGroup: (groupId: string) => void;
  /** Move tab `id` to the slot of tab `overId` (drag & drop). Pinned stay first. */
  moveTab: (id: string, overId: string) => void;
  setTabGroups: (groups: TabGroup[]) => void;
};

/** Keep tabs of one group next to each other (anchored on the group's first tab). */
export function keepGroupsContiguous(tabs: Tab[]): Tab[] {
  const out: Tab[] = [];
  const placed = new Set<string>();
  for (const t of tabs) {
    if (placed.has(t.id)) continue;
    if (!t.groupId || t.pinned) {
      out.push(t);
      placed.add(t.id);
      continue;
    }
    for (const g of tabs) {
      if (g.groupId === t.groupId && !g.pinned && !placed.has(g.id)) {
        out.push(g);
        placed.add(g.id);
      }
    }
  }
  return out;
}

export function pruneTabGroups(groups: TabGroup[], tabs: Tab[]): TabGroup[] {
  const used = new Set(tabs.map((t) => t.groupId).filter(Boolean));
  const next = groups.filter((g) => used.has(g.id));
  return next.length === groups.length ? groups : next;
}

function nextColor(groups: TabGroup[]): TabGroupColor {
  const used = new Set(groups.map((g) => g.color));
  return (
    TAB_GROUP_COLORS.find((c) => !used.has(c)) ??
    TAB_GROUP_COLORS[groups.length % TAB_GROUP_COLORS.length]
  );
}

export const createTabGroupsSlice: StateCreator<StoreState, [], [], TabGroupsSlice> = (
  set,
  get,
) => ({
  tabGroups: [],

  createTabGroup: (tabId, opts) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab || tab.pinned) return null;
    const id = opts?.id ?? uid();
    set((s) => {
      const groups = [
        ...s.tabGroups,
        {
          id,
          name: opts?.name ?? '',
          color: opts?.color ?? nextColor(s.tabGroups),
          ...(opts?.byExtension ? { byExtension: true } : {}),
        },
      ];
      const tabs = keepGroupsContiguous(
        s.tabs.map((t) => (t.id === tabId ? { ...t, groupId: id } : t)),
      );
      return { tabs, tabGroups: pruneTabGroups(groups, tabs) };
    });
    return id;
  },

  addTabToGroup: (tabId, groupId) =>
    set((s) => {
      if (!s.tabGroups.some((g) => g.id === groupId)) return {};
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab || tab.pinned) return {};
      const rest = s.tabs.filter((t) => t.id !== tabId);
      let at = -1;
      rest.forEach((t, i) => {
        if (t.groupId === groupId) at = i;
      });
      rest.splice(at + 1, 0, { ...tab, groupId });
      const tabs = keepGroupsContiguous(rest);
      return { tabs, tabGroups: pruneTabGroups(s.tabGroups, tabs) };
    }),

  removeTabFromGroup: (tabId) =>
    set((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab?.groupId) return {};
      const gid = tab.groupId;
      const rest = s.tabs.filter((t) => t.id !== tabId);
      let at = rest.length - 1;
      rest.forEach((t, i) => {
        if (t.groupId === gid) at = i;
      });
      rest.splice(at + 1, 0, { ...tab, groupId: undefined });
      return { tabs: rest, tabGroups: pruneTabGroups(s.tabGroups, rest) };
    }),

  updateTabGroup: (groupId, patch) =>
    set((s) => ({
      tabGroups: s.tabGroups.map((g) =>
        g.id === groupId ? { ...g, ...patch, name: (patch.name ?? g.name).slice(0, 60) } : g,
      ),
    })),

  toggleTabGroupCollapsed: (groupId) => {
    const s = get();
    const g = s.tabGroups.find((x) => x.id === groupId);
    if (!g) return;
    const collapsing = !g.collapsed;
    set({
      tabGroups: s.tabGroups.map((x) => (x.id === groupId ? { ...x, collapsed: collapsing } : x)),
    });
    const active = s.tabs.find((t) => t.id === s.activeId);
    if (collapsing && active?.groupId === groupId) {
      const idx = s.tabs.indexOf(active);
      const visible = (t: Tab) => t.groupId !== groupId;
      const after = s.tabs.slice(idx + 1).find(visible);
      const before = [...s.tabs.slice(0, idx)].reverse().find(visible);
      const next = after ?? before;
      if (next) s.setActive(next.id);
    }
  },

  ungroupTabs: (groupId) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.groupId === groupId ? { ...t, groupId: undefined } : t)),
      tabGroups: s.tabGroups.filter((g) => g.id !== groupId),
    })),

  closeTabGroup: (groupId) => {
    const ids = get()
      .tabs.filter((t) => t.groupId === groupId)
      .map((t) => t.id);
    for (const id of ids) get().closeTab(id);
    set((s) => ({ tabGroups: pruneTabGroups(s.tabGroups, s.tabs) }));
  },

  moveTab: (id, overId) =>
    set((s) => {
      const from = s.tabs.findIndex((t) => t.id === id);
      const to = s.tabs.findIndex((t) => t.id === overId);
      if (from < 0 || to < 0 || from === to) return {};
      const moving = s.tabs[from];
      const mate = partnerOf(s.splits, id);
      if (mate === overId) {
        const next = [...s.tabs];
        [next[from], next[to]] = [next[to], next[from]];
        const splits = s.splits.map((x) =>
          x.left === id || x.right === id ? { ...x, left: x.right, right: x.left } : x,
        );
        return { tabs: next, splits };
      }
      const target = s.tabs[to];
      // Pinned and unpinned tabs never swap sides.
      if (Boolean(moving.pinned) !== Boolean(target.pinned)) return {};
      const next = [...s.tabs];
      next.splice(from, 1);
      next.splice(to, 0, { ...moving, groupId: moving.pinned ? undefined : target.groupId });
      // The two tabs of a split move as one.
      const other = next.find((t) => t.id === mate);
      if (other && Boolean(other.pinned) === Boolean(moving.pinned)) {
        next.splice(next.indexOf(other), 1);
        const at = next.findIndex((t) => t.id === id);
        const left = s.splits.some((x) => x.left === mate);
        next.splice(left ? at : at + 1, 0, { ...other, groupId: next[at].groupId });
      }
      const tabs = keepGroupsContiguous(next);
      return { tabs, tabGroups: pruneTabGroups(s.tabGroups, tabs) };
    }),

  setTabGroups: (groups) => set({ tabGroups: groups }),
});
