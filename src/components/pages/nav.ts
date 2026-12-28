import {
  BOOKMARKS_URL,
  DOWNLOADS_URL,
  EXTENSIONS_URL,
  HISTORY_URL,
  isTorTab,
  useStore,
  type SettingsTab,
} from '../../store';
import { t } from '../../i18n/core';
import { requestSettingsSearch } from '../../lib/settingsJump';

/** Everything the side list of Vio's own pages can open. */
export type LibraryId = 'bookmarks' | 'history' | 'downloads' | 'extensions' | 'passwords';
export type SettingsId =
  | 'general'
  | 'look'
  | 'home'
  | 'search'
  | 'tabs'
  | 'downloads-settings'
  | 'privacy'
  | 'adblock'
  | 'advanced'
  | 'about';
export type PageId = LibraryId | SettingsId;

export const LIBRARY: { id: LibraryId; label: string; url?: string }[] = [
  { id: 'bookmarks', label: 'internal.bookmarks', url: BOOKMARKS_URL },
  { id: 'history', label: 'internal.history', url: HISTORY_URL },
  { id: 'downloads', label: 'internal.downloads', url: DOWNLOADS_URL },
  { id: 'extensions', label: 'internal.extensions', url: EXTENSIONS_URL },
  { id: 'passwords', label: 'settings.nav.passwords' },
];

export const SETTINGS: { id: SettingsId; label: string }[] = [
  { id: 'general', label: 'settings.nav.general' },
  { id: 'look', label: 'settings.nav.look' },
  { id: 'home', label: 'settings.nav.home' },
  { id: 'search', label: 'settings.nav.search' },
  { id: 'tabs', label: 'settings.nav.tabs' },
  { id: 'downloads-settings', label: 'settings.nav.downloads' },
  { id: 'privacy', label: 'settings.nav.privacy' },
  { id: 'adblock', label: 'settings.nav.adblock' },
  { id: 'advanced', label: 'settings.nav.advanced' },
  { id: 'about', label: 'settings.nav.about' },
];

/** Settings live under the older tab names, which menus and shortcuts also use. */
const TAB_OF: Partial<Record<PageId, SettingsTab>> = { 'downloads-settings': 'downloads' };

/** Old tab names → the page (and the group on it) that holds the options today. */
const FROM_TAB: Partial<Record<SettingsTab, { page: PageId; anchor?: string }>> = {
  downloads: { page: 'downloads-settings' },
  extensions: { page: 'general' },
  sidebar: { page: 'look', anchor: 'sidebar' },
  shortcuts: { page: 'home', anchor: 'shortcuts' },
  performance: { page: 'advanced', anchor: 'performance' },
  resources: { page: 'advanced', anchor: 'resources' },
};

export function pageForTab(tab: SettingsTab): { page: PageId; anchor?: string } {
  return FROM_TAB[tab] ?? { page: tab as PageId };
}

export function openPage(id: PageId) {
  const st = useStore.getState();
  const lib = LIBRARY.find((x) => x.id === id);
  if (lib?.url) {
    const active = st.tabs.find((x) => x.id === st.activeId);
    // A Tor window never opens the normal profile's library.
    if (!active || isTorTab(active)) return;
    st.updateTab(st.activeId, { url: lib.url, title: t(lib.label) });
    st.setView('browser');
    return;
  }
  // Picking a page ends a search that was open in Settings.
  requestSettingsSearch('');
  st.setSettingsTab(TAB_OF[id] ?? (id as SettingsTab));
}
