import { t as tr } from '../i18n/core';
import type { BookmarkFolder, SearchEngine, Settings, Shortcut, SideApp, ThemeId } from './types';

export const ACCENT_SWATCHES: { id: string; className: string; value: string }[] = [
  { id: '1', className: 'ui-swatch-1', value: '#6b9eff' },
  { id: '2', className: 'ui-swatch-2', value: '#4db6e2' },
  { id: '3', className: 'ui-swatch-3', value: '#6fbf8a' },
  { id: '4', className: 'ui-swatch-4', value: '#e7a067' },
  { id: '5', className: 'ui-swatch-5', value: '#b388ff' },
  { id: '6', className: 'ui-swatch-6', value: '#f07178' },
  { id: '7', className: 'ui-swatch-7', value: '#c5c9d0' },
  { id: '8', className: 'ui-swatch-8', value: '#2f6fed' },
];

export const HOME_GRID_PX = 8;

export const HOME_URL = 'about:home';
export const TOR_HOME_URL = 'about:tor';
export const HISTORY_URL = 'about:history';
export const DOWNLOADS_URL = 'about:downloads';
export const BOOKMARKS_URL = 'about:bookmarks';
export const EXTENSIONS_URL = 'about:extensions';
export const SETTINGS_URL = 'about:settings';
export const ABOUT_URL = 'djxxr://about';
export const ABOUT_URL_ALT = 'about:about';

export const BOOKMARKS_BAR_FOLDER_ID = 'folder-bar';
export const BOOKMARKS_OTHER_FOLDER_ID = 'folder-other';

export const DEFAULT_BOOKMARK_FOLDERS: BookmarkFolder[] = [
  { id: BOOKMARKS_BAR_FOLDER_ID, title: tr('folders.bookmarksBar') },
  { id: BOOKMARKS_OTHER_FOLDER_ID, title: tr('folders.otherBookmarks') },
];

export const SEARCH_ENGINES: {
  id: SearchEngine;
  label: string;
  group: 'web' | 'privacy' | 'onion' | 'local' | 'custom';
  hint?: string;
}[] = [
  { id: 'brave', label: 'Brave Search', group: 'web' },
  { id: 'google', label: 'Google', group: 'web' },
  { id: 'bing', label: 'Bing', group: 'web' },
  { id: 'yandex', label: 'Yandex', group: 'web' },
  { id: 'ddg', label: 'DuckDuckGo', group: 'privacy' },
  { id: 'startpage', label: 'Startpage', group: 'privacy' },
  { id: 'qwant', label: 'Qwant', group: 'privacy' },
  { id: 'ecosia', label: 'Ecosia', group: 'privacy' },
  { id: 'swisscows', label: 'Swisscows', group: 'privacy' },
  {
    id: 'ahmia',
    label: 'Ahmia (onion index)',
    group: 'onion',
    get hint() {
      return tr('search.ahmiaHint');
    },
  },
  {
    id: 'onionland',
    label: 'OnionLand Search',
    group: 'onion',
    get hint() {
      return tr('search.onionlandHint');
    },
  },
  {
    id: 'searx',
    get label() {
      return tr('search.searx');
    },
    group: 'local',
  },
  {
    id: 'custom',
    get label() {
      return tr('search.custom');
    },
    group: 'custom',
  },
];

export const THEMES: Record<
  ThemeId,
  {
    label: string;
    bg: string;
    elev: string;
    side: string;
    fg: string;
    fg2: string;
    fg3: string;
    line: string;
    accent: string;
  }
> = {
  black: {
    label: 'Black',
    bg: '#000000',
    elev: '#0b0b0c',
    side: '#0b0b0c',
    fg: '#f1f1f2',
    fg2: '#a3a4a8',
    fg3: '#7f8086',
    line: 'rgba(255,255,255,0.1)',
    accent: '#a9b4c6',
  },
  midnight: {
    label: 'Midnight',
    bg: '#08090c',
    elev: '#12151c',
    side: '#12151c',
    fg: '#f2f3f5',
    fg2: '#9da4af',
    fg3: '#768191',
    line: 'rgba(255,255,255,0.08)',
    accent: '#6b9eff',
  },
  graphite: {
    label: 'Graphite',
    bg: '#111214',
    elev: '#1a1c1f',
    side: '#1a1c1f',
    fg: '#eceef0',
    fg2: '#a5a9af',
    fg3: '#80858f',
    line: 'rgba(255,255,255,0.09)',
    accent: '#c5c9d0',
  },
  ocean: {
    label: 'Ocean',
    bg: '#071018',
    elev: '#0e1a24',
    side: '#0e1a24',
    fg: '#e8f1f7',
    fg2: '#8eabb8',
    fg3: '#668798',
    line: 'rgba(120,180,210,0.12)',
    accent: '#4db6e2',
  },
  forest: {
    label: 'Forest',
    bg: '#0a110d',
    elev: '#121a15',
    side: '#121a15',
    fg: '#eaf2ec',
    fg2: '#96ab9c',
    fg3: '#728778',
    line: 'rgba(140,190,150,0.12)',
    accent: '#6fbf8a',
  },
  ember: {
    label: 'Ember',
    bg: '#120c0a',
    elev: '#1c1410',
    side: '#1c1410',
    fg: '#f5eee8',
    fg2: '#b5a196',
    fg3: '#8f7d71',
    line: 'rgba(220,150,100,0.12)',
    accent: '#e7a067',
  },
  violet: {
    label: 'Violet',
    bg: '#0e0b14',
    elev: '#171320',
    side: '#171320',
    fg: '#f0ecf7',
    fg2: '#ab9eba',
    fg3: '#877c95',
    line: 'rgba(180,140,220,0.12)',
    accent: '#b388ff',
  },
  slate: {
    label: 'Slate',
    bg: '#0f1419',
    elev: '#171e26',
    side: '#171e26',
    fg: '#e9eef3',
    fg2: '#a0abb7',
    fg3: '#788897',
    line: 'rgba(160,180,200,0.1)',
    accent: '#7ec8e3',
  },
  paper: {
    label: 'Paper',
    bg: '#F3F3F7',
    elev: '#FBFBFD',
    side: '#F6F6FA',
    fg: '#1C1C1E',
    fg2: '#57575E',
    fg3: '#6D6D76',
    line: 'rgba(15, 15, 25, 0.05)',
    accent: '#7B6CF0',
  },
};

/** Not for choosing: the look of Tor windows. */
export const TOR_THEME = {
  bg: '#110d1d',
  elev: '#1a142b',
  side: '#1a142b',
  fg: '#f2effa',
  fg2: '#bab1d0',
  fg3: '#978db0',
  line: 'rgba(190,170,255,0.14)',
  accent: '#a78bfa',
};

export const DEFAULT_SHORTCUTS: Shortcut[] = [
  { id: 'gmail', label: 'Gmail', url: 'https://mail.google.com/' },
  { id: 'drive', label: 'Drive', url: 'https://drive.google.com/' },
  { id: 'yt', label: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'calendar', label: tr('defaults.calendar'), url: 'https://calendar.google.com/' },
];

export const DEFAULT_SIDE_APPS: SideApp[] = [
  { id: 'messenger', label: 'Messenger', url: 'https://www.messenger.com/' },
  { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/app' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'gmail-side', label: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox' },
];

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'brave',
  searchLanguage: 'en',
  uiLocale: 'auto',
  searxUrl: 'http://127.0.0.1:8080',
  customSearchUrl: 'https://duckduckgo.com/?q=%s',
  torProxyUrl: 'socks5://127.0.0.1:9050',
  torSeenDisclaimer: false,
  torDaemonAutostart: false,
  torBridgeMode: 'none',
  torBridgeLines: '',
  privacyPreset: 'standard',
  privacySiteExceptions: [],
  privacyClearOnQuit: false,
  privacyClearOnQuitKeep: [],
  privacyStripTracking: true,
  privacySecGpc: true,
  privacyDnt: false,
  privacyReferrerPolicy: true,
  privacyThirdPartyCookies: 'trackers',
  privacyHttpsOnly: 'upgrade',
  privacyDoh: 'automatic',
  privacyDohCustom: '',
  privacyChromeUa: true,
  privacyWebRtc: 'public_only',
  privacyFingerprint: false,
  privacyLocalNetwork: 'ask',
  privacySearchSuggest: true,
  privacyAllowAppNetwork: true,
  historyRetention: '90',
  adblockUpdateLists: true,
  adblockEnabled: true,
  adblockNetwork: true,
  adblockCosmetic: true,
  adblockTrackers: true,
  adblockCustomRules: '',
  adblockLevel: 'standard',
  adblockExceptions: [],
  adblockBuiltinDisabled: [],
  adblockListsEnabled: {
    easylist: true,
    easyprivacy: true,
    ublock: true,
    peterlowe: true,
  },
  openSearchInNewTab: false,
  suggestHistory: true,
  suggestBangs: true,
  homepage: HOME_URL,
  startupMode: 'session',
  startupPages: '',
  downloadsFolder: '',
  downloadsAskWhere: false,
  sidebarWidth: 220,
  sidebarCollapsed: false,
  showSidebar: true,
  sidebarMode: 'on',
  sidebarPush: false,
  sidebarOpacity: 100,
  sidePanelOpen: false,
  sidePanelWidth: 420,
  activeSideAppId: null,
  theme: 'paper',
  onboardingDone: false,
  accent: '#7B6CF0',
  useThemeAccent: true,
  uiGlass: true,
  glassBlur: 24,
  glassOpacity: 0.8,
  uiMotion: true,
  uiDensity: 'comfortable',
  openExternalInApp: true,
  newTabIsSearch: true,
  appName: 'Vio',
  omniboxPlaceholder: '',
  homeHeadline: '',
  homeSubline: '',
  homePlaceholder: '',
  homeShowGreeting: false,
  homeShowClock: true,
  homeShowDate: true,
  homeShowApps: true,
  homeShowSearch: true,
  homeShowRecent: false,
  homeShowBangs: false,
  homeShowBrand: false,
  homeShowEngine: true,
  homeShowNotes: false,
  homeShowStats: false,
  homeNotes: '',
  homeTodos: [],
  homeAppsStyle: 'icons',
  homeLayout: 'dashboard',
  homeAlign: 'center',
  homeLayoutPreset: 'centered',
  homeDensity: 'comfortable',
  homeWidgets: [],
  homeChrome: [],
  homeWidgetStyle: 'glass',
  homeWidgetRadius: 14,
  homeGridGap: 12,
  homeLayoutLock: false,
  bgStyle: 'soft',
  homeBgImage: null,
  homeBgBlur: 0,
  homeBgDim: 20,
  homeBgFit: 'cover',
  homeBgZoom: 100,
  homeTextColor: '',
  homeClockStyle: 'thin',
  homeShowSeconds: false,
  clock24h: true,
  perfMode: 'balanced',
  perfHardwareAcceleration: true,
  perfLinuxVideoDecode: false,
  perfCardFilms: true,
  perfBackgroundThrottling: true,
  perfLazyTabs: true,
  perfDiscardTabs: true,
  perfDiscardMinutes: 30,
  perfDiscardKeepPinned: true,
  tabArchiveHours: 12,
  perfReduceMotion: false,
  perfSmoothScrolling: true,
  perfSpellcheck: true,
  perfBlockHeavyMedia: false,
  perfCacheMb: 256,
  perfLowPowerClock: false,
  passwordsEnabled: true,
  passwordsIdleMinutes: 15,
  passwordsAutofill: true,
  passwordsOfferSave: true,
  passwordsGenerator: {
    passphrase: false,
    length: 20,
    lower: true,
    upper: true,
    digits: true,
    symbols: true,
    ambiguous: false,
    words: 6,
    separator: '-',
    capitalize: true,
    number: true,
  },
  allowInspect: true,
  zoomFactors: {},
  minFontSize: 0,
  lightSites: [],
  translateOffer: true,
  newsAfterUpdate: true,
  translateAlways: [],
  translateNever: [],
  closeWindowWithLastTab: true,
  showBookmarksBar: true,
  // New profiles: only on the new-tab page. Stored user choices are never rewritten.
  bookmarksBarMode: 'newtab' as const,
  darkPageScrollbars: true,
  youtubeGlow: false,
  pageColorScheme: 'system',
  uiSoundsEnabled: false,
  soundProfile: 'ios',
  soundVolume: 55,
  soundTyping: true,
  soundTabs: true,
  soundUi: true,
  soundDownloads: true,
  themeFollowSystem: false,
  themeDarkPick: 'midnight',
  autoPipOnTabSwitch: false,
  linkPreviewEnabled: true,
};

export const MAX_CLOSED_TABS = 25;
export const MAX_CLOSED_WINDOWS = 5;

export const PERSIST_KEY = 'moja-przegladarka-v8';
