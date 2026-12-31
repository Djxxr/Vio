import type { StateCreator } from 'zustand';
import { restoreTabHistory } from '../lib/tabSessionHistory';
import { t } from '../i18n/core';
import { newTabMode } from '../lib/tabPartition';
import { HOME_URL, MAX_CLOSED_TABS, MAX_CLOSED_WINDOWS } from './constants';
import { isPrivateTab, isTorTab, sortTabsPinnedFirst } from './tabHelpers';
import type { StoreState } from './storeState';
import { toClosedTab } from './toClosedTab';
import type { ClosedTab, ClosedWindow, Tab } from './types';
import { uid } from './uid';

export type SessionSlice = {
  /** Recently closed normal tabs (Tor never here), mirrored to session.json */
  closedTabs: ClosedTab[];
  closedWindows: ClosedWindow[];
  sessionReady: boolean;

  reopenClosedTab: () => string | null;
  pushClosedWindow: () => void;
  setClosedWindows: (wins: ClosedWindow[]) => void;
  /** `keepOpen`: the pages open now stay, next to the restored ones. */
  restoreSessionTabs: (
    tabs: Tab[],
    activeId: string | null,
    closedTabs?: ClosedTab[],
    keepOpen?: boolean,
  ) => void;
  setClosedTabs: (closed: ClosedTab[]) => void;
  setSessionReady: (v: boolean) => void;
};

export const createSessionSlice: StateCreator<StoreState, [], [], SessionSlice> = (set, get) => ({
  closedTabs: [],
  closedWindows: [],
  sessionReady: false,

  reopenClosedTab: () => {
    const { closedTabs, tabs } = get();
    const entry = closedTabs[0];
    if (entry) {
      const id = uid();
      const insertAt = Math.min(Math.max(0, entry.index), tabs.length);
      const tab: Tab = {
        id,
        url: entry.url,
        title: entry.title || t('tabs.untitled'),
        favicon: entry.favicon,
        pinned: Boolean(entry.pinned),
        second: entry.second,
        navHistory: entry.navHistory || null,
        lastActiveAt: Date.now(),
        discarded: true,
        ...newTabMode(tabs),
      };
      restoreTabHistory(id, entry.navHistory);
      const next = [...tabs];
      next.splice(insertAt, 0, tab);
      set({
        tabs: sortTabsPinnedFirst(next),
        activeId: id,
        closedTabs: closedTabs.slice(1),
        view: 'browser',
      });
      get().setActive(id);
      return id;
    }
    void window.shell?.sessionPopClosedWindow?.().then((win) => {
      if (!win?.tabs?.length) return;
      void window.shell?.newWindow?.({
        restoreTabs: win.tabs.map((t) => ({
          url: t.url,
          title: t.title,
          favicon: t.favicon,
          pinned: t.pinned,
          second: t.second,
          navHistory: t.navHistory as Tab['navHistory'],
        })),
      });
    });
    return 'window';
  },
  pushClosedWindow: () => {
    const { tabs } = get();
    const entries = tabs
      .map((t, i) => (!isTorTab(t) && !isPrivateTab(t) ? toClosedTab(t, i) : null))
      .filter(Boolean) as ClosedTab[];
    if (!entries.length) return;
    void window.shell?.sessionPushClosedWindow?.(entries);
  },
  setClosedWindows: (wins) => set({ closedWindows: (wins || []).slice(0, MAX_CLOSED_WINDOWS) }),
  restoreSessionTabs: (incoming, activeId, closed, keepOpen) => {
    const tabs = sortTabsPinnedFirst(
      incoming
        .filter((t) => t && t.mode !== 'tor')
        .map((t) => ({
          ...t,
          mode: (t.mode === 'private' ? 'private' : 'normal') as Tab['mode'],
          partition: undefined,
          discarded: true,
          lastActiveAt: t.lastActiveAt || Date.now(),
        })),
    );
    for (const tab of tabs) restoreTabHistory(tab.id, tab.navHistory);
    const { tabs: open, activeId: front } = get();
    const since = keepOpen
      ? open.filter((t) => t.url !== HOME_URL && !tabs.some((x) => x.id === t.id))
      : [];
    if (!tabs.length) {
      const nid = uid();
      set({
        tabs: [{ id: nid, title: t('pages.newTab'), url: HOME_URL, mode: 'normal', pinned: false }],
        activeId: nid,
        closedTabs: (closed || []).slice(0, MAX_CLOSED_TABS),
        sessionReady: true,
      });
      return;
    }
    const aid =
      since.find((t) => t.id === front)?.id ||
      (activeId && tabs.some((t) => t.id === activeId) ? activeId : null) ||
      tabs.find((t) => t.pinned)?.id ||
      tabs[0].id;
    set({
      tabs: sortTabsPinnedFirst([
        ...tabs.map((t) => (t.id === aid ? { ...t, discarded: false } : t)),
        ...since,
      ]),
      activeId: aid,
      closedTabs: (closed || [])
        .filter((c) => c && !/\.onion\b/i.test(c.url))
        .slice(0, MAX_CLOSED_TABS),
      sessionReady: true,
      view: 'browser',
    });
  },
  setClosedTabs: (closed) => set({ closedTabs: closed.slice(0, MAX_CLOSED_TABS) }),
  setSessionReady: (v) => set({ sessionReady: v }),
});
