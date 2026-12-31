import { titleForInternalUrl } from '../lib/tabNavigate';
import { isTorWindow } from '../lib/windowBoot';
import type { StateCreator } from 'zustand';
import { DEFAULT_SIDE_APPS, SETTINGS_URL } from './constants';
import type { StoreState } from './storeState';
import { isTorTab } from './tabHelpers';
import type { SettingsTab, SideApp } from './types';
import { uid } from './uid';

/** Side panel page of an extension (chrome.sidePanel). With `tabId` it belongs to that page alone. */
export type ExtPanel = {
  id: string;
  name: string;
  url: string;
  icon?: string | null;
  /** webContents id of the page. */
  tabId?: number;
};
export const extPanelKey = (p: { id: string; tabId?: number }) => `${p.id}:${p.tabId ?? ''}`;
/** The panel for the page in front. */
export function panelForPage(panels: ExtPanel[], pageId: number | null): ExtPanel | null {
  const newest = [...panels].reverse();
  return (
    newest.find((p) => p.tabId !== undefined && p.tabId === pageId) ??
    newest.find((p) => p.tabId === undefined) ??
    null
  );
}
export const EXT_PANEL = 'extension-panel';

export type UiSlice = {
  /** Pages (webContents ids) that extensions drive now, with the names of those extensions. */
  drivenPages: Record<number, { names: string[]; paused: boolean }>;
  setDrivenPage: (webContentsId: number, page: { names: string[]; paused: boolean }) => void;
  /** All open ones: a panel beside a tab in the background goes on working. */
  extPanels: ExtPanel[];
  /** webContents id of the page in front. */
  frontPageId: number | null;
  view: 'browser' | 'settings';
  settingsTab: SettingsTab;
  sideApps: SideApp[];

  setView: (v: StoreState['view']) => void;
  setSettingsTab: (t: SettingsTab) => void;
  openLibrary: (url: string) => void;
  addSideApp: (s: Omit<SideApp, 'id'> & { id?: string }) => void;
  removeSideApp: (id: string) => void;
  reorderSideApps: (orderedIds: string[]) => void;
  setSideAppMuted: (id: string, muted: boolean) => void;
  setSideAppBackground: (id: string, background: boolean) => void;
  openSideApp: (id: string) => void;
  openExtPanel: (panel: ExtPanel) => void;
  closeExtPanels: (gone: (panel: ExtPanel) => boolean) => void;
  setFrontPage: (webContentsId: number | null) => void;
  closeSidePanel: () => void;
};

const isInFront = (panel: ExtPanel, pageId: number | null) =>
  panel.tabId === undefined || panel.tabId === pageId;

const showExt = ({ settings }: StoreState) => ({
  ...settings,
  // Without the sidebar there is no place for the panel.
  sidebarMode: settings.sidebarMode === 'off' ? ('auto' as const) : settings.sidebarMode,
  showSidebar: true,
  sidePanelOpen: true,
  activeSideAppId: EXT_PANEL,
});

/** The side panel does not stay open empty. */
const settleExt = ({ settings }: StoreState, panels: ExtPanel[], pageId: number | null) =>
  settings.activeSideAppId === EXT_PANEL && !panelForPage(panels, pageId)
    ? { ...settings, sidePanelOpen: false, activeSideAppId: null }
    : settings;

export const createUiSlice: StateCreator<StoreState, [], [], UiSlice> = (set, get) => ({
  view: 'browser',
  settingsTab: 'general',
  sideApps: [...DEFAULT_SIDE_APPS],
  extPanels: [],
  frontPageId: null,
  drivenPages: {},

  setDrivenPage: (webContentsId, page) =>
    set((s) => {
      const { [webContentsId]: _gone, ...rest } = s.drivenPages;
      return { drivenPages: page.names.length ? { ...rest, [webContentsId]: page } : rest };
    }),
  setView: (v) => set({ view: v }),
  /** Settings are a tab like History or Bookmarks, so opening them never unloads the page. */
  setSettingsTab: (tab) => {
    const { tabs, activeId } = get();
    const active = tabs.find((x) => x.id === activeId);
    if (!active || isTorTab(active)) {
      set({ settingsTab: tab, view: 'settings' });
      return;
    }
    set({ settingsTab: tab });
    get().openLibrary(SETTINGS_URL);
  },
  /** Settings, history and the like. Never in place of a page: what was typed or played there would be lost. */
  openLibrary: (url) => {
    const { tabs, activeId, newTab, setActive, updateTab } = get();
    const active = tabs.find((x) => x.id === activeId);
    if (!active || isTorTab(active)) return;
    set({ view: 'browser' });
    if (active.url === url) return;
    // Otherwise the keyboard stays with the page that is no longer seen.
    (globalThis.document?.activeElement as HTMLElement | null | undefined)?.blur?.();
    const title = titleForInternalUrl(url, false);
    const open = tabs.find((x) => x.url === url && !isTorTab(x));
    if (active.url.startsWith('about:')) {
      updateTab(active.id, { url, title });
    } else if (open) {
      setActive(open.id);
    } else {
      newTab(url, { besideId: active.id });
      updateTab(get().activeId, { title });
    }
  },
  addSideApp: (s) =>
    set((st) => ({
      sideApps: [
        ...st.sideApps.filter((x) => x.id !== (s.id ?? '')),
        { id: s.id ?? uid(), label: s.label, url: s.url },
      ],
    })),
  removeSideApp: (id) =>
    set((s) => ({
      sideApps: s.sideApps.filter((x) => x.id !== id),
      settings:
        s.settings.activeSideAppId === id
          ? { ...s.settings, activeSideAppId: null, sidePanelOpen: false }
          : s.settings,
    })),
  reorderSideApps: (orderedIds) =>
    set((s) => {
      const byId = new Map(s.sideApps.map((a) => [a.id, a]));
      const next: SideApp[] = [];
      for (const id of orderedIds) {
        const app = byId.get(id);
        if (app) {
          next.push(app);
          byId.delete(id);
        }
      }
      for (const rest of byId.values()) next.push(rest);
      return { sideApps: next };
    }),
  setSideAppMuted: (id, muted) =>
    set((s) => ({
      sideApps: s.sideApps.map((a) => (a.id === id ? { ...a, muted: Boolean(muted) } : a)),
    })),
  setSideAppBackground: (id, background) =>
    set((s) => ({
      sideApps: s.sideApps.map((a) => (a.id === id ? { ...a, background } : a)),
    })),
  openSideApp: (id) => {
    const app = get().sideApps.find((a) => a.id === id);
    if (!app) return;
    // Side apps use the ordinary connection and the accounts of the user.
    const front = get().tabs.find((t) => t.id === get().activeId);
    if (front?.mode === 'tor' || isTorWindow()) return;
    const cur = get().settings;
    if (cur.sidePanelOpen && cur.activeSideAppId === id) {
      set({ settings: { ...cur, sidePanelOpen: false } });
      return;
    }
    set({
      settings: {
        ...cur,
        showSidebar: true,
        sidePanelOpen: true,
        activeSideAppId: id,
      },
    });
  },
  openExtPanel: (panel) =>
    set((s) => {
      const key = extPanelKey(panel);
      const extPanels = [...s.extPanels.filter((p) => extPanelKey(p) !== key), panel];
      return { extPanels, ...(isInFront(panel, s.frontPageId) ? { settings: showExt(s) } : {}) };
    }),
  closeExtPanels: (gone) =>
    set((s) => {
      const extPanels = s.extPanels.filter((p) => !gone(p));
      if (extPanels.length === s.extPanels.length) return {};
      return { extPanels, settings: settleExt(s, extPanels, s.frontPageId) };
    }),
  setFrontPage: (frontPageId) =>
    set((s) => {
      if (s.frontPageId === frontPageId) return {};
      const own = s.extPanels.some((p) => p.tabId !== undefined && p.tabId === frontPageId);
      // A panel of this very page comes back with it, unless another side app is open.
      if (own && !s.settings.sidePanelOpen) return { frontPageId, settings: showExt(s) };
      return { frontPageId, settings: settleExt(s, s.extPanels, frontPageId) };
    }),
  closeSidePanel: () => {
    const { settings, extPanels, frontPageId, closeExtPanels } = get();
    const shown =
      settings.activeSideAppId === EXT_PANEL ? panelForPage(extPanels, frontPageId) : null;
    if (shown) closeExtPanels((p) => p === shown);
    else set({ settings: { ...settings, sidePanelOpen: false } });
  },
});
