import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  applyOneShotLocalFlags,
  deriveHomeLayoutPreset,
  historyMustStayEphemeral,
  mergeBangs,
  normalizeSettingsFields,
} from '../lib/persistMerge';
import { DEFAULT_BANGS, migrateBangsToDdg, resolveBang } from '../lib/bangs';
import { getDefaultBookmarkFolders } from '../lib/getDefaultBookmarkFolders';
import {
  ACCENT_SWATCHES,
  ABOUT_URL,
  ABOUT_URL_ALT,
  BOOKMARKS_BAR_FOLDER_ID,
  BOOKMARKS_OTHER_FOLDER_ID,
  BOOKMARKS_URL,
  DEFAULT_BOOKMARK_FOLDERS,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  DEFAULT_SIDE_APPS,
  DOWNLOADS_URL,
  EXTENSIONS_URL,
  SETTINGS_URL,
  HISTORY_URL,
  HOME_GRID_PX,
  HOME_URL,
  PERSIST_KEY,
  SEARCH_ENGINES,
  THEMES,
  TOR_HOME_URL,
} from './constants';
import {
  applyHomeLayoutPreset,
  chromeSizeToPx,
  createHomeSlice,
  defaultHomeChrome,
  defaultHomeWidgets,
  layoutHomeChromeCentered,
  layoutHomeChromeLeft,
  layoutHomeChromeTop,
  layoutWidgetsInCenteredRow,
  layoutWidgetsInLeftRow,
  legacyWidgetSize,
  migrateHomeWidgets,
  normalizeHomeChrome,
  normalizeHomeWidgets,
  packHomeChromeVertical,
  placeNewHomeWidget,
  widgetCells,
  widgetSizeCells,
  WIDGET_MAX,
  WIDGET_MIN,
} from './homeSlice';
import { createSessionSlice } from './sessionSlice';
import {
  applyPerfPreset,
  applyThemeToDom,
  engineLabel,
  normalizeInput,
  resolveBangWithSettings,
  searchHome,
  searchUrl,
  searchLanguageParams,
} from './settingsHelpers';
import { isPrivateWindow, isTorWindow } from '../lib/windowBoot';
import { createSettingsSlice } from './settingsSlice';
import type { StoreState } from './storeState';
import {
  isBookmarkableUrl,
  isOnionUrl,
  isPrivateTab,
  isTorTab,
  sortTabsPinnedFirst,
} from './tabHelpers';
import { createTabsSlice } from './tabsSlice';
import { createSplitsSlice, settleSplits } from './splits';
import { createTabGroupsSlice } from './tabGroupsSlice';
import { createUiSlice } from './uiSlice';
import type { Settings } from './types';

DEFAULT_SETTINGS.homeWidgets = defaultHomeWidgets(DEFAULT_SETTINGS);
DEFAULT_SETTINGS.homeChrome = defaultHomeChrome();

let savedZoomFactors: Settings['zoomFactors'] = {};
let loaded = false;

type PersistSnapshot = {
  state: Partial<StoreState>;
  version?: number;
};

/** The parts of the state as they were last written. */
let written: unknown[] = [];
/** In a private window the settings are written without the zoom of its sites. */
let forDisk: { from?: Settings; settings?: Settings } = {};

function settingsForDisk(settings: Settings): Settings {
  if (!isPrivateWindow() && !isTorWindow()) return settings;
  if (forDisk.from !== settings || forDisk.settings?.zoomFactors !== savedZoomFactors)
    forDisk = { from: settings, settings: { ...settings, zoomFactors: savedZoomFactors } };
  return forDisk.settings!;
}

const partsForDisk = (s: StoreState) => ({
  // Zoom is stored per site, so in a private or Tor window it would leave the site's name on disk.
  settings: settingsForDisk(s.settings),
  bangs: s.bangs,
  shortcuts: s.shortcuts,
  sideApps: s.sideApps,
});

const safePersistStorage = {
  getItem: (name: string): PersistSnapshot | null => {
    let raw: string | null;
    try {
      raw = localStorage.getItem(name);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PersistSnapshot;
    } catch (err) {
      try {
        localStorage.setItem(`${name}.corrupt-${Date.now()}`, raw);
        localStorage.removeItem(name);
      } catch {}
      console.warn(
        '[persist] corrupted localStorage — restored default settings (backup .corrupt-*)',
        err,
      );
      try {
        window.dispatchEvent(
          new CustomEvent('djxxr-persist-reset', {
            detail: { reason: 'corrupt-json', key: name },
          }),
        );
      } catch {}
      return null;
    }
  },
  setItem: (name: string, value: PersistSnapshot) => {
    // Called after every change of anything, a tab brought to the front included. Writing the same again
    // costs time here and makes every other window read its settings anew.
    const parts = Object.values(value.state);
    if (parts.length === written.length && parts.every((part, i) => part === written[i])) return;
    try {
      localStorage.setItem(name, JSON.stringify(value));
      written = parts;
    } catch (err) {
      console.warn('[persist] setItem failed', err);
    }
  },
  removeItem: (name: string) => {
    try {
      localStorage.removeItem(name);
    } catch {}
  },
};

export const useStore = create<StoreState>()(
  persist(
    (...a) => ({
      ...createTabsSlice(...a),
      ...createTabGroupsSlice(...a),
      ...createSplitsSlice(...a),
      ...createSessionSlice(...a),
      ...createSettingsSlice(...a),
      ...createUiSlice(...a),
      ...createHomeSlice(),
    }),
    {
      name: PERSIST_KEY,
      storage: safePersistStorage,
      partialize: partsForDisk,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<StoreState>;
        let mergedSettings: Settings = { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) };
        // Saved before this protection existed: the strict level gets its strict value.
        if (p.settings?.privacyPreset === 'strict' && !p.settings.privacyLocalNetwork) {
          mergedSettings.privacyLocalNetwork = 'block';
        }
        mergedSettings.homeWidgets = migrateHomeWidgets(mergedSettings);
        mergedSettings.homeChrome = normalizeHomeChrome(mergedSettings.homeChrome);
        mergedSettings = normalizeSettingsFields(
          mergedSettings as unknown as Record<string, unknown>,
        ) as unknown as Settings;
        if (!(p.settings as Settings | undefined)?.homeLayoutPreset) {
          mergedSettings.homeLayoutPreset = deriveHomeLayoutPreset(mergedSettings);
        }
        const storage =
          typeof localStorage !== 'undefined'
            ? {
                getItem: (k: string) => localStorage.getItem(k),
                setItem: (k: string, v: string) => localStorage.setItem(k, v),
              }
            : null;
        mergedSettings = applyOneShotLocalFlags(
          mergedSettings as unknown as Record<string, unknown>,
          storage,
        ) as unknown as Settings;
        // First-run welcome only on a brand-new profile: anyone with saved settings skips it.
        if (p.settings && (p.settings as Partial<Settings>).onboardingDone === undefined) {
          mergedSettings.onboardingDone = true;
        }
        savedZoomFactors = mergedSettings.zoomFactors;
        // Later merges bring what another window saved, and its side panel is its own business.
        if (loaded) {
          mergedSettings.sidePanelOpen = current.settings.sidePanelOpen;
          mergedSettings.activeSideAppId = current.settings.activeSideAppId;
        }
        loaded = true;
        const bookmarkFolders = Array.isArray(p.bookmarkFolders)
          ? p.bookmarkFolders
          : current.bookmarkFolders;
        const folders = [...bookmarkFolders];
        for (const def of getDefaultBookmarkFolders()) {
          if (!folders.some((f) => f.id === def.id)) folders.unshift(def);
        }
        return {
          ...current,
          ...p,
          settings: mergedSettings,
          bangs: mergeBangs(p.bangs, current.bangs),
          shortcuts: p.shortcuts?.length ? p.shortcuts : current.shortcuts,
          sideApps: Array.isArray(p.sideApps) ? p.sideApps : current.sideApps,
          history: historyMustStayEphemeral<StoreState['history'][number]>(p.history),
          bookmarks: Array.isArray(p.bookmarks) ? p.bookmarks : current.bookmarks,
          bookmarkFolders: folders,
        };
      },
      onRehydrateStorage: () => (state) => {
        const items = state?.history;
        if (Array.isArray(items) && items.length) {
          void window.shell?.historyImportQueries?.(items).then(() => {
            useStore.setState({ history: [] });
          });
        }
        void import('../lib/bookmarksSync').then((m) => m.initBookmarksDiskSync());
      },
    },
  ),
);

useStore.subscribe((s, prev) => {
  if (s.tabs === prev.tabs && s.splits === prev.splits && s.activeId === prev.activeId) return;
  const change = settleSplits(s);
  if (change) useStore.setState(change);
});

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (e.key !== PERSIST_KEY || !e.newValue) return;
    void useStore.persist.rehydrate();
    // It came from there, so it does not go back: two windows would write in turns for ever.
    written = Object.values(partsForDisk(useStore.getState()));
  });
}

export type { StoreState };
export type { TabGroup, TabGroupColor } from './tabGroupsSlice';
export type { Split, SplitSide } from './splits';
export { clampRatio, isShownTab, partnerOf, shownSplit, splitNeighbour } from './splits';
export { isTabGroupColor, TAB_GROUP_COLORS } from './tabGroupsSlice';

export type {
  PasswordGeneratorOptions,
  Bang,
  BgStyle,
  Bookmark,
  BookmarkFolder,
  BookmarksBarMode,
  ClosedTab,
  ClosedWindow,
  HistoryItem,
  HomeAlign,
  HomeChromeId,
  HomeChromeItem,
  HomeClockStyle,
  HomeLayout,
  HomeLayoutPreset,
  HomeTodoItem,
  HomeWidget,
  HomeWidgetAnchor,
  HomeWidgetSize,
  HomeWidgetStyle,
  HomeWidgetType,
  PerfMode,
  SearchEngine,
  SearchLanguage,
  UiLocale,
  UiLocaleSetting,
  ReaderLook,
  Settings,
  SettingsTab,
  Shortcut,
  SideApp,
  StartupMode,
  Tab,
  ThemeId,
  PageColorScheme,
  SoundProfile,
  UiDensity,
} from './types';

export {
  ACCENT_SWATCHES,
  ABOUT_URL,
  ABOUT_URL_ALT,
  BOOKMARKS_BAR_FOLDER_ID,
  BOOKMARKS_OTHER_FOLDER_ID,
  BOOKMARKS_URL,
  DEFAULT_BOOKMARK_FOLDERS,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  DEFAULT_SIDE_APPS,
  DOWNLOADS_URL,
  EXTENSIONS_URL,
  SETTINGS_URL,
  HISTORY_URL,
  HOME_GRID_PX,
  HOME_URL,
  PERSIST_KEY,
  SEARCH_ENGINES,
  THEMES,
  TOR_HOME_URL,
};

export {
  applyHomeLayoutPreset,
  chromeSizeToPx,
  defaultHomeChrome,
  defaultHomeWidgets,
  layoutHomeChromeCentered,
  layoutHomeChromeLeft,
  layoutHomeChromeTop,
  layoutWidgetsInCenteredRow,
  layoutWidgetsInLeftRow,
  legacyWidgetSize,
  migrateHomeWidgets,
  normalizeHomeChrome,
  normalizeHomeWidgets,
  packHomeChromeVertical,
  placeNewHomeWidget,
  widgetCells,
  widgetSizeCells,
  WIDGET_MAX,
  WIDGET_MIN,
};

export {
  applyPerfPreset,
  applyThemeToDom,
  engineLabel,
  normalizeInput,
  resolveBangWithSettings,
  searchHome,
  searchUrl,
  searchLanguageParams,
};

export { isBookmarkableUrl, isOnionUrl, isPrivateTab, isTorTab, sortTabsPinnedFirst };

export { DEFAULT_BANGS, migrateBangsToDdg, resolveBang };
