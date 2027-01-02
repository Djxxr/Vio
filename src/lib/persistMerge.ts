import { SIDE_TABS } from '../features/tabs/sideTabs';
import { DEFAULT_BANGS, migrateBangsToDdg, type Bang } from './bangs';

export type PersistStorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const DARK_THEME_IDS = [
  'black',
  'midnight',
  'graphite',
  'ocean',
  'forest',
  'ember',
  'violet',
  'slate',
];

export type HomeLayoutPreset = 'centered' | 'top' | 'left' | 'custom';

export function deriveHomeLayoutPreset(settings: {
  homeLayoutPreset?: string;
  homeAlign?: string;
  homeLayout?: string;
  homeShowClock?: boolean;
  homeShowApps?: boolean;
}): HomeLayoutPreset {
  const preset = settings.homeLayoutPreset;
  if (preset === 'search') return 'top';
  if (preset === 'centered' || preset === 'top' || preset === 'left' || preset === 'custom') {
    return preset;
  }
  const a = settings.homeAlign;
  const l = settings.homeLayout;
  if (l === 'minimal' || (!settings.homeShowClock && !settings.homeShowApps)) {
    return 'top';
  }
  if (a === 'left' || l === 'stack') {
    return 'left';
  }
  return 'centered';
}

export function historyMustStayEphemeral<T>(persistedHistory: unknown): T[] {
  return (Array.isArray(persistedHistory) ? persistedHistory : []) as T[];
}

export function applyOneShotLocalFlags(
  mergedSettings: Record<string, unknown>,
  storage: PersistStorageLike | null | undefined,
): Record<string, unknown> {
  if (!storage) return mergedSettings;
  const out: Record<string, unknown> = { ...mergedSettings };
  try {
    if (!storage.getItem('djxxr-allow-inspect-default-v1')) {
      out.allowInspect = true;
      storage.setItem('djxxr-allow-inspect-default-v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('djxxr-search-suggest-on-v1')) {
      out.privacySearchSuggest = true;
      out.privacyAllowAppNetwork = true;
      out.suggestHistory = true;
      out.newTabIsSearch = true;
      storage.setItem('djxxr-search-suggest-on-v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('djxxr-spellcheck-default-v1')) {
      out.perfSpellcheck = true;
      storage.setItem('djxxr-spellcheck-default-v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('djxxr-ui-locale-auto-v1')) {
      out.uiLocale = 'auto';
      storage.setItem('djxxr-ui-locale-auto-v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('djxxr-bookmarks-bar-always-v1')) {
      if (out.bookmarksBarMode === 'never' || out.showBookmarksBar === false) {
        out.bookmarksBarMode = 'always';
        out.showBookmarksBar = true;
      }
      storage.setItem('djxxr-bookmarks-bar-always-v1', '1');
    }
  } catch {}
  // One-shot: soft light (Paper) for installs still on the old midnight default.
  try {
    if (!storage.getItem('vio_light_start_v1')) {
      if (!out.theme || out.theme === 'midnight') {
        out.theme = 'paper';
        out.uiGlass = true;
        out.uiMotion = true;
        if (typeof out.glassBlur !== 'number' || (out.glassBlur as number) < 20) out.glassBlur = 24;
        if (typeof out.glassOpacity !== 'number' || (out.glassOpacity as number) < 0.65) {
          out.glassOpacity = 0.8;
        }
      }
      storage.setItem('vio_light_start_v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('vio_ios_refresh_v1')) {
      if (!out.theme || out.theme === 'midnight') {
        out.theme = 'paper';
        out.uiGlass = true;
        out.uiMotion = true;
        out.glassBlur = 24;
        out.glassOpacity = 0.82;
      }
      out.homeShowGreeting = false;
      storage.setItem('vio_ios_refresh_v1', '1');
    }
  } catch {}
  try {
    if (!storage.getItem('vio_widget_style_v2')) {
      out.homeWidgetStyle = 'glass';
      storage.setItem('vio_widget_style_v2', '1');
    }
  } catch {}
  return out;
}

const oneOf = <T>(value: unknown, all: readonly T[], otherwise: T) =>
  all.includes(value as T) ? (value as T) : otherwise;

function normalizeReader(raw: unknown) {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    size: oneOf(r.size, [15, 17, 19, 21, 24, 28, 32], 19),
    width: oneOf(r.width, ['narrow', 'normal', 'wide'], 'normal'),
    font: oneOf(r.font, ['serif', 'sans'], 'serif'),
    paper: oneOf(r.paper, ['light', 'sepia', 'dark'], null as string | null),
    rate: oneOf(r.rate, [0.75, 1, 1.25, 1.5, 2], 1),
  };
}

export function normalizeSettingsFields(merged: Record<string, unknown>): Record<string, unknown> {
  const s: Record<string, unknown> = { ...merged };
  if (!Array.isArray(s.homeTodos)) s.homeTodos = [];
  s.homeLayoutPreset = deriveHomeLayoutPreset(s);
  if (
    s.homeWidgetStyle !== 'transparent' &&
    s.homeWidgetStyle !== 'glass' &&
    s.homeWidgetStyle !== 'solid'
  ) {
    s.homeWidgetStyle = 'glass';
  }
  if (typeof s.homeGridGap !== 'number') s.homeGridGap = 12;
  if (typeof s.homeLayoutLock !== 'boolean') s.homeLayoutLock = false;
  if (s.homeBgImage === undefined) s.homeBgImage = null;
  if (typeof s.homeBgImage === 'string' && s.homeBgImage.startsWith('data:')) {
    s.homeBgImage = null;
    if (s.bgStyle === 'custom') s.bgStyle = 'soft';
  }
  if (typeof s.homeBgBlur !== 'number') s.homeBgBlur = 0;
  if (typeof s.homeBgDim !== 'number') s.homeBgDim = 20;
  if (s.homeBgFit !== 'contain') s.homeBgFit = 'cover';
  if (typeof s.homeBgZoom !== 'number' || !(s.homeBgZoom >= 25 && s.homeBgZoom <= 300)) {
    s.homeBgZoom = 100;
  }
  if (typeof s.homeTextColor !== 'string' || !/^#[\da-f]{6}$/i.test(s.homeTextColor)) {
    s.homeTextColor = '';
  }
  if (
    s.homeClockStyle !== 'thin' &&
    s.homeClockStyle !== 'classic' &&
    s.homeClockStyle !== 'mono'
  ) {
    s.homeClockStyle = 'thin';
  }
  if (typeof s.homeShowSeconds !== 'boolean') s.homeShowSeconds = false;
  if (typeof s.homeShowSearch !== 'boolean') s.homeShowSearch = true;
  if (s.bgStyle === 'custom' && !s.homeBgImage) s.bgStyle = 'soft';
  if (s.sidebarMode !== 'on' && s.sidebarMode !== 'auto' && s.sidebarMode !== 'off') {
    s.sidebarMode = s.showSidebar ? 'on' : 'off';
  } else {
    s.showSidebar = s.sidebarMode !== 'off';
  }
  // The panel of an extension is not open after a start.
  if (s.activeSideAppId === 'extension-panel') {
    s.activeSideAppId = null;
    s.sidePanelOpen = false;
  }
  if (typeof s.allowInspect !== 'boolean') s.allowInspect = true;
  delete s.automationEnabled;
  if (typeof s.privacySearchSuggest !== 'boolean') s.privacySearchSuggest = true;
  if (typeof s.privacyAllowAppNetwork !== 'boolean') s.privacyAllowAppNetwork = true;
  if (typeof s.newTabIsSearch !== 'boolean') s.newTabIsSearch = true;
  if (s.searchLanguage !== 'auto' && s.searchLanguage !== 'en' && s.searchLanguage !== 'pl') {
    s.searchLanguage = 'auto';
  }
  if (s.uiLocale !== 'auto' && s.uiLocale !== 'pl' && s.uiLocale !== 'en') {
    s.uiLocale = 'auto';
  }
  if (typeof s.perfSpellcheck !== 'boolean') s.perfSpellcheck = true;
  if (typeof s.perfDiscardTabs !== 'boolean') s.perfDiscardTabs = true;
  if (typeof s.perfDiscardKeepPinned !== 'boolean') s.perfDiscardKeepPinned = true;
  {
    const m = typeof s.perfDiscardMinutes === 'number' ? s.perfDiscardMinutes : 30;
    if (!s.perfDiscardTabs || m <= 0) {
      s.perfDiscardMinutes = 30;
    } else if (m <= 15) s.perfDiscardMinutes = 15;
    else if (m <= 30) s.perfDiscardMinutes = 30;
    else s.perfDiscardMinutes = 60;
  }
  {
    const h = typeof s.tabArchiveHours === 'number' ? s.tabArchiveHours : 12;
    if (!Number.isFinite(h) || h <= 0) s.tabArchiveHours = 0;
    else if (h <= 6) s.tabArchiveHours = 6;
    else if (h <= 12) s.tabArchiveHours = 12;
    else s.tabArchiveHours = 24;
  }
  for (const key of ['lightSites', 'translateAlways', 'translateNever', 'forgetSites'])
    if (!Array.isArray(s[key])) s[key] = [];
  s.reader = normalizeReader(s.reader);
  s.tabsPlace = oneOf(s.tabsPlace, ['top', 'side'], 'top');
  s.sideTabsWidth = SIDE_TABS.fit(typeof s.sideTabsWidth === 'number' ? s.sideTabsWidth : NaN);
  if (!s.zoomFactors || typeof s.zoomFactors !== 'object') s.zoomFactors = {};
  if (typeof s.showBookmarksBar !== 'boolean') s.showBookmarksBar = false;
  {
    const mode = s.bookmarksBarMode;
    if (mode !== 'always' && mode !== 'newtab' && mode !== 'never') {
      s.bookmarksBarMode = s.showBookmarksBar ? 'always' : 'never';
    }
    s.showBookmarksBar = s.bookmarksBarMode === 'always' || s.bookmarksBarMode === 'newtab';
  }
  if (typeof s.darkPageScrollbars !== 'boolean') s.darkPageScrollbars = true;
  if (
    s.pageColorScheme !== 'system' &&
    s.pageColorScheme !== 'light' &&
    s.pageColorScheme !== 'dark'
  ) {
    s.pageColorScheme = 'system';
  }
  if (s.theme === 'paper' && s.pageColorScheme === 'dark') {
    s.pageColorScheme = 'light';
  }
  if (typeof s.uiSoundsEnabled !== 'boolean') s.uiSoundsEnabled = false;
  if (s.soundProfile !== 'ios' && s.soundProfile !== 'tactile' && s.soundProfile !== 'minimal') {
    s.soundProfile = 'ios';
  }
  if (typeof s.soundVolume !== 'number' || Number.isNaN(s.soundVolume)) s.soundVolume = 55;
  else s.soundVolume = Math.max(0, Math.min(100, Math.round(s.soundVolume as number)));
  if (typeof s.themeFollowSystem !== 'boolean') s.themeFollowSystem = false;
  if (!DARK_THEME_IDS.includes(s.themeDarkPick as string)) {
    s.themeDarkPick = DARK_THEME_IDS.includes(s.theme as string) ? s.theme : 'midnight';
  }
  if (typeof s.soundTyping !== 'boolean') s.soundTyping = true;
  if (typeof s.soundTabs !== 'boolean') s.soundTabs = true;
  if (typeof s.soundUi !== 'boolean') s.soundUi = true;
  if (typeof s.soundDownloads !== 'boolean') s.soundDownloads = true;
  if (typeof s.autoPipOnTabSwitch !== 'boolean') s.autoPipOnTabSwitch = false;
  if (typeof s.linkPreviewEnabled !== 'boolean') s.linkPreviewEnabled = true;
  if (s.adblockLevel !== 'standard' && s.adblockLevel !== 'strict') s.adblockLevel = 'standard';
  if (!Array.isArray(s.adblockExceptions)) s.adblockExceptions = [];
  if (!Array.isArray(s.adblockBuiltinDisabled)) s.adblockBuiltinDisabled = [];
  if (!s.adblockListsEnabled || typeof s.adblockListsEnabled !== 'object') {
    s.adblockListsEnabled = {
      easylist: true,
      easyprivacy: true,
      ublock: true,
      peterlowe: true,
    };
  }
  delete s.torProxyEnabled;
  return s;
}

export function mergeBangs(persisted: Bang[] | undefined, current: Bang[]): Bang[] {
  return migrateBangsToDdg(
    persisted?.length ? persisted : current.length ? current : [...DEFAULT_BANGS],
  );
}
