export type Tab = {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  lastActiveAt?: number;
  discarded?: boolean;
  /** Scroll Y captured before discard, restored once on wake (RAM only). */
  scrollY?: number;
  /** Isolated Tor browsing, never mix with normal tabs */
  mode?: 'normal' | 'tor' | 'private';
  loadError?: {
    errorCode: number;
    description: string;
    url: string;
    kind?: 'crash' | 'network';
  } | null;
  partition?: string;
  /** Pinned tabs stay left, restore always, narrow chrome */
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
  /** What the page does right now; never saved. */
  audible?: boolean;
  mic?: boolean;
  camera?: boolean;
  /** Its sign-ins are those of the second account. */
  second?: boolean;
  navHistory?: {
    url?: string;
    title?: string;
    urlChain?: string[];
    index?: number;
  } | null;
};

export type ClosedTab = {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  second?: boolean;
  index: number;
  navHistory?: Tab['navHistory'];
  closedAt: number;
};

export type ClosedWindow = {
  tabs: ClosedTab[];
  closedAt: number;
};

export type StartupMode = 'session' | 'newtab' | 'pages';

export type { Bang } from '../lib/bangs';

/** Shortcuts with the same `group` share one tile. */
export type Shortcut = { id: string; label: string; url: string; group?: string };
export type Bookmark = {
  id: string;
  title: string;
  url: string;
  folderId?: string;
  createdAt: number;
  /** Bar: show favicon only (no title label). */
  iconOnly?: boolean;
};

export type BookmarksBarMode = 'always' | 'newtab' | 'never';
export type BookmarkFolder = {
  id: string;
  title: string;
  parentId?: string;
  /** How many bookmarks of the parent stand before it; without it the folder comes last. */
  at?: number;
};
export type HistoryItem = { q: string; at: number };
export type SideApp = {
  id: string;
  label: string;
  url: string;
  muted?: boolean;
  /** Loaded with Vio, so that its unread messages are counted before it is opened. */
  background?: boolean;
};

export type SearchEngine =
  | 'brave'
  | 'google'
  | 'bing'
  | 'ddg'
  | 'searx'
  | 'startpage'
  | 'qwant'
  | 'ecosia'
  | 'swisscows'
  | 'yandex'
  | 'ahmia'
  | 'onionland'
  | 'custom';

export type SearchLanguage = 'auto' | 'en' | 'pl';

export type UiLocale = 'pl' | 'en';
export type UiLocaleSetting = 'auto' | UiLocale;

export type HomeLayout = 'dashboard' | 'split' | 'stack' | 'minimal';
export type HomeAlign = 'left' | 'center';
export type BgStyle = 'solid' | 'soft' | 'panel' | 'mesh' | 'vignette' | 'custom';
export type HomeClockStyle = 'thin' | 'classic' | 'mono';

export type ThemeId =
  'black' | 'midnight' | 'graphite' | 'ocean' | 'forest' | 'ember' | 'violet' | 'slate' | 'paper';
export type UiDensity = 'comfortable' | 'compact';
export type PageColorScheme = 'system' | 'light' | 'dark';
export type SoundProfile = 'ios' | 'tactile' | 'minimal';
export type PerfMode = 'balanced' | 'performance' | 'saver';

export type HomeWidgetType =
  'weather' | 'notes' | 'todo' | 'calendar' | 'recent' | 'downloads' | 'resources';

export type HomeWidgetSize = 'S' | 'M' | 'L';
export type HomeWidgetAnchor = 'center' | 'left' | 'right';

export type HomeWidgetStyle = 'transparent' | 'glass' | 'solid';

export type HomeWidget = {
  id: string;
  type: HomeWidgetType;
  size: HomeWidgetSize;
  anchor: HomeWidgetAnchor;
  x: number;
  y: number;
  settings: Record<string, unknown>;
  /** Per-widget card style; omit / undefined = inherit global homeWidgetStyle */
  style?: HomeWidgetStyle;
  /** Own size in grid cells, set by dragging the corner; replaces S/M/L. */
  box?: { w: number; h: number };
};

export type HomeLayoutPreset = 'centered' | 'top' | 'left' | 'custom';

export type HomeChromeId = 'clock' | 'search' | 'shortcuts';

export type HomeChromeItem = {
  id: HomeChromeId;
  anchor: HomeWidgetAnchor;
  x: number;
  y: number;
};

export type HomeTodoItem = { id: string; text: string; done: boolean };

export type PasswordGeneratorOptions = {
  passphrase: boolean;
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  ambiguous: boolean;
  words: number;
  separator: string;
  capitalize: boolean;
  number: boolean;
};

/** How an article looks in reading mode. `paper` follows the theme until it is chosen. */
export type ReaderLook = {
  size: number;
  width: 'narrow' | 'normal' | 'wide';
  font: 'serif' | 'sans';
  paper: 'light' | 'sepia' | 'dark' | null;
  /** Speed of reading aloud. */
  rate: number;
};

export type Settings = {
  /** First-run welcome finished or skipped (existing profiles count as done). */
  onboardingDone?: boolean;
  searchEngine: SearchEngine;
  searchLanguage: SearchLanguage;
  /** Interface language: 'auto' follows the system (Polish -> PL, otherwise EN). */
  uiLocale: UiLocaleSetting;
  searxUrl: string;
  customSearchUrl: string;
  torProxyUrl: string;
  torSeenDisclaimer: boolean;
  torDaemonAutostart: boolean;
  torBridgeMode: 'none' | 'obfs4' | 'snowflake' | 'meek' | 'custom';
  torBridgeLines: string;
  privacyPreset: 'standard' | 'strict' | 'custom';
  privacySiteExceptions: string[];
  privacyClearOnQuit: boolean;
  privacyClearOnQuitKeep: string[];
  privacyStripTracking: boolean;
  privacySecGpc: boolean;
  privacyDnt: boolean;
  privacyReferrerPolicy: boolean;
  privacyThirdPartyCookies: 'trackers' | 'all' | 'allow';
  privacyHttpsOnly: 'upgrade' | 'block' | 'off';
  privacyDoh: 'automatic' | 'quad9' | 'cloudflare' | 'mullvad' | 'nextdns' | 'custom' | 'off';
  privacyDohCustom: string;
  privacyChromeUa: boolean;
  privacyWebRtc: 'public_only' | 'disable_udp' | 'default';
  privacyFingerprint: boolean;
  privacyLocalNetwork: 'ask' | 'block' | 'off';
  privacySearchSuggest: boolean;
  privacyAllowAppNetwork: boolean;
  historyRetention: '7' | '30' | '90' | 'always' | 'off';
  adblockUpdateLists: boolean;
  adblockEnabled: boolean;
  adblockNetwork: boolean;
  adblockCosmetic: boolean;
  adblockTrackers: boolean;
  adblockCustomRules: string;
  adblockLevel: 'standard' | 'strict';
  adblockExceptions: string[];
  adblockBuiltinDisabled: string[];
  adblockListsEnabled: Record<string, boolean>;
  openSearchInNewTab: boolean;
  suggestHistory: boolean;
  suggestBangs: boolean;
  homepage: string;
  startupMode: StartupMode;
  startupPages: string;
  downloadsFolder: string;
  downloadsAskWhere: boolean;
  showSidebar: boolean;
  sidebarMode: 'on' | 'auto' | 'off';
  /** Hidden sidebar: when it slides out, the page moves aside instead of lying under it. */
  sidebarPush: boolean;
  /** Hidden sidebar: how solid it is when it slides out, in percent. */
  sidebarOpacity: number;
  sidePanelOpen: boolean;
  sidePanelWidth: number;
  activeSideAppId: string | null;
  theme: ThemeId;
  accent: string;
  useThemeAccent: boolean;
  uiGlass: boolean;
  glassBlur: number;
  glassOpacity: number;
  uiMotion: boolean;
  uiDensity: UiDensity;
  newTabIsSearch: boolean;
  appName: string;
  omniboxPlaceholder: string;
  homeHeadline: string;
  homeSubline: string;
  homeShowGreeting: boolean;
  homeShowClock: boolean;
  homeShowDate: boolean;
  homeShowApps: boolean;
  homeShowSearch: boolean;
  homeShowRecent: boolean;
  homeShowBrand: boolean;
  homeShowEngine: boolean;
  homeShowNotes: boolean;
  homeShowStats: boolean;
  homeNotes: string;
  homeTodos: HomeTodoItem[];
  homeLayout: HomeLayout;
  homeAlign: HomeAlign;
  homeLayoutPreset: HomeLayoutPreset;
  homeWidgets: HomeWidget[];
  homeChrome: HomeChromeItem[];
  homeWidgetStyle: HomeWidgetStyle;
  homeGridGap: number;
  homeLayoutLock: boolean;
  bgStyle: BgStyle;
  homeBgImage: string | null;
  homeBgBlur: number;
  homeBgDim: number;
  homeBgFit: 'cover' | 'contain';
  /** Size of the picture in percent. */
  homeBgZoom: number;
  /** Color of the clock and other words on the start page; empty = from the theme. */
  homeTextColor: string;
  homeClockStyle: HomeClockStyle;
  homeShowSeconds: boolean;
  clock24h: boolean;
  perfMode: PerfMode;
  perfHardwareAcceleration: boolean;
  /** Linux: films on the graphics card even where Chromium does not trust it. */
  perfLinuxVideoDecode: boolean;
  /** YouTube: take the kind of film that the graphics card can decode. */
  perfCardFilms: boolean;
  perfBackgroundThrottling: boolean;
  perfLazyTabs: boolean;
  perfDiscardTabs: boolean;
  /** Idle minutes before discard: 15 | 30 | 60 (ignored when perfDiscardTabs is false). */
  perfDiscardMinutes: number;
  /** Do not auto-discard pinned tabs (manual sleep still allowed). */
  perfDiscardKeepPinned: boolean;
  tabArchiveHours: number;
  perfReduceMotion: boolean;
  perfSmoothScrolling: boolean;
  perfSpellcheck: boolean;
  perfCacheMb: number;
  perfLowPowerClock: boolean;
  /** Password manager (UI preferences, the vault lives in main only) */
  passwordsEnabled: boolean;
  passwordsIdleMinutes: number;
  passwordsAutofill: boolean;
  passwordsOfferSave: boolean;
  passwordsGenerator: PasswordGeneratorOptions;
  allowInspect: boolean;
  /** By host; '*' is the zoom of all the others. */
  zoomFactors: Record<string, number>;
  /** No text on pages smaller than this; 0 leaves it to them. */
  minFontSize: number;
  /** Hosts shown in the light look although Vio is dark. */
  lightSites: string[];
  tabsPlace: 'top' | 'side';
  sideTabsWidth: number;
  reader: ReaderLook;
  /** Sites that lose their data when their last tab is closed. */
  forgetSites: string[];
  translateOffer: boolean;
  /** The window with what is new, once after an update. */
  newsAfterUpdate: boolean;
  /** Languages translated without a click. */
  translateAlways: string[];
  /** Hosts where Vio does not offer it. */
  translateNever: string[];
  closeWindowWithLastTab: boolean;
  showBookmarksBar: boolean;
  bookmarksBarMode: BookmarksBarMode;
  darkPageScrollbars: boolean;
  youtubeGlow: boolean;
  pageColorScheme: PageColorScheme;
  uiSoundsEnabled: boolean;
  soundProfile: SoundProfile;
  soundVolume: number;
  soundTyping: boolean;
  soundTabs: boolean;
  soundUi: boolean;
  soundDownloads: boolean;
  themeFollowSystem: boolean;
  themeDarkPick: ThemeId;
  autoPipOnTabSwitch: boolean;
  linkPreviewEnabled: boolean;
};

export type SettingsTab =
  | 'general'
  | 'search'
  | 'home'
  | 'look'
  | 'sidebar'
  | 'shortcuts'
  | 'privacy'
  | 'adblock'
  | 'passwords'
  | 'performance'
  | 'resources'
  | 'advanced'
  | 'tabs'
  | 'downloads'
  | 'extensions'
  | 'import'
  | 'about';
