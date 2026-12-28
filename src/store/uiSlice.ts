import type { StateCreator } from 'zustand';
import { t } from '../i18n/core';
import { DEFAULT_SIDE_APPS, SETTINGS_URL } from './constants';
import type { StoreState } from './storeState';
import { isTorTab } from './tabHelpers';
import type { SettingsTab, SideApp } from './types';
import { uid } from './uid';

/** Side panel page of an extension (chrome.sidePanel). */
export type ExtPanel = { id: string; name: string; url: string; icon?: string | null };
export const EXT_PANEL = 'extension-panel';

export type UiSlice = {
  /** Pages (webContents ids) that extensions drive now, with the names of those extensions. */
  drivenPages: Record<number, string[]>;
  setDrivenPage: (webContentsId: number, names: string[]) => void;
  extPanel: ExtPanel | null;
  view: 'browser' | 'settings';
  settingsTab: SettingsTab;
  sideApps: SideApp[];

  setView: (v: StoreState['view']) => void;
  setSettingsTab: (t: SettingsTab) => void;
  addSideApp: (s: Omit<SideApp, 'id'> & { id?: string }) => void;
  removeSideApp: (id: string) => void;
  reorderSideApps: (orderedIds: string[]) => void;
  setSideAppMuted: (id: string, muted: boolean) => void;
  openSideApp: (id: string) => void;
  openExtPanel: (panel: ExtPanel | null) => void;
  closeSidePanel: () => void;
};

export const createUiSlice: StateCreator<StoreState, [], [], UiSlice> = (set, get) => ({
  view: 'browser',
  settingsTab: 'general',
  sideApps: [...DEFAULT_SIDE_APPS],
  extPanel: null,
  drivenPages: {},

  setDrivenPage: (webContentsId, names) =>
    set((s) => {
      const { [webContentsId]: _gone, ...rest } = s.drivenPages;
      return { drivenPages: names.length ? { ...rest, [webContentsId]: names } : rest };
    }),
  setView: (v) => set({ view: v }),
  /** Settings are a tab like History or Bookmarks, so opening them never unloads the page. */
  setSettingsTab: (tab) => {
    const { tabs, activeId, newTab, setActive, updateTab } = get();
    const active = tabs.find((x) => x.id === activeId);
    if (!active || isTorTab(active)) {
      set({ settingsTab: tab, view: 'settings' });
      return;
    }
    set({ settingsTab: tab });
    if (active.url === SETTINGS_URL) return;
    const title = t('common.settings');
    const open = tabs.find((x) => x.url === SETTINGS_URL && !isTorTab(x));
    if (active.url.startsWith('about:')) {
      updateTab(active.id, { url: SETTINGS_URL, title });
    } else if (open) {
      setActive(open.id);
    } else {
      newTab(SETTINGS_URL, { besideId: active.id });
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
  openSideApp: (id) => {
    const app = get().sideApps.find((a) => a.id === id);
    if (!app) return;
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
      const { settings } = s;
      if (!panel) {
        return settings.activeSideAppId === EXT_PANEL
          ? {
              extPanel: null,
              settings: { ...settings, sidePanelOpen: false, activeSideAppId: null },
            }
          : { extPanel: null };
      }
      return {
        extPanel: panel,
        settings: {
          ...settings,
          // Without the sidebar there is no place for the panel.
          sidebarMode: settings.sidebarMode === 'off' ? 'auto' : settings.sidebarMode,
          showSidebar: true,
          sidePanelOpen: true,
          activeSideAppId: EXT_PANEL,
        },
      };
    }),
  closeSidePanel: () =>
    set((s) => ({
      extPanel: s.settings.activeSideAppId === EXT_PANEL ? null : s.extPanel,
      settings: { ...s.settings, sidePanelOpen: false },
    })),
});
