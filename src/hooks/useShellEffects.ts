import { av1BurdensProcessor } from '../lib/videoDecoding';
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SaveOffer } from '../features/tabs';
import { resolveUiLocale, setUiLocale } from '../i18n/core';
import { applyThemeToDom, isPrivateTab, isTorTab, THEMES, useStore, type Settings } from '../store';
import { isInternalPageUrl, titleForInternalUrl } from '../lib/tabNavigate';
import type { WindowChromeMode } from '../lib/windowBoot';
import { t as translate } from '../i18n/core';
import { dismissToast, toast } from '../lib/toast';
import { offerAfterNavigation } from '../lib/saveOffer';

export type UseShellEffectsArgs = {
  settings: Settings;
  activeId: string;
  activeUrl: string | undefined;
  activeTabId: string | undefined;
  activeIsTor: boolean;
  windowMode: WindowChromeMode;
  htmlFullscreen: boolean;
  setSaveOffer: Dispatch<SetStateAction<SaveOffer | null>>;
  patchSettings: (patch: Partial<Settings>) => void;
};

export function useShellEffects({
  settings,
  activeId,
  activeUrl,
  activeTabId,
  activeIsTor,
  windowMode,
  htmlFullscreen,
  setSaveOffer,
  patchSettings,
}: UseShellEffectsArgs): void {
  const themeKey = [
    settings.theme,
    settings.accent,
    settings.useThemeAccent,
    settings.glassBlur,
    settings.glassOpacity,
    settings.uiGlass,
    settings.uiMotion,
    settings.uiDensity,
    settings.tabsPlace,
    settings.perfReduceMotion,
    settings.pageColorScheme,
    settings.themeFollowSystem,
  ].join('|');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    const settings = settingsRef.current;
    applyThemeToDom(settings, windowMode);
    const prefersReduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.dataset.reduceMotion =
      settings.perfReduceMotion || !settings.uiMotion || prefersReduce ? 'on' : 'off';
  }, [themeKey, windowMode]);

  const followOs = settings.themeFollowSystem;
  const darkPick = settings.themeDarkPick;
  useEffect(() => {
    if (!followOs || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      const want = mq.matches ? darkPick || 'midnight' : 'paper';
      if (settings.theme === want) return;
      patchSettings({
        theme: want,
        themeFollowSystem: true,
        ...(settings.useThemeAccent ? { accent: THEMES[want].accent } : {}),
      });
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followOs, darkPick, settings.theme]);

  useEffect(() => {
    const locale = resolveUiLocale(settings.uiLocale);
    setUiLocale(locale);
    void window.shell?.setUiLocale?.(locale);
    // Names of Vio's own pages were written in the language of that moment.
    const { tabs, updateTab } = useStore.getState();
    for (const tab of tabs) {
      if (!isInternalPageUrl(tab.url)) continue;
      const title = titleForInternalUrl(tab.url, isTorTab(tab), isPrivateTab(tab));
      if (title !== tab.title) updateTab(tab.id, { title });
    }
  }, [settings.uiLocale]);

  useEffect(() => {
    void window.shell?.perfBoot?.({
      hardwareAcceleration: settings.perfHardwareAcceleration,
      linuxVideoDecode: Boolean(settings.perfLinuxVideoDecode),
      smoothScrolling: settings.perfSmoothScrolling,
      backgroundThrottling: settings.perfBackgroundThrottling,
      cacheMb: settings.perfCacheMb,
      reduceRenderers: settings.perfMode === 'saver',
      memoryCapMb:
        settings.perfMode === 'saver' ? 512 : settings.perfMode === 'performance' ? 1024 : 768,
    });
    void window.shell?.perfApplySession?.({
      cacheMb: settings.perfCacheMb,
      backgroundThrottling: settings.perfBackgroundThrottling,
      spellcheck: settings.perfSpellcheck !== false,
    });
    void window.shell?.spellcheckConfig?.({ enabled: settings.perfSpellcheck !== false });
  }, [
    settings.perfHardwareAcceleration,
    settings.perfLinuxVideoDecode,
    settings.perfSmoothScrolling,
    settings.perfBackgroundThrottling,
    settings.perfCacheMb,
    settings.perfMode,
    settings.perfSpellcheck,
  ]);

  useEffect(() => {
    let gone = false;
    const wanted = settings.perfCardFilms !== false;
    void (wanted ? av1BurdensProcessor() : Promise.resolve(false)).then((skipAv1) => {
      if (!gone) void window.shell?.perfBoot?.({ skipAv1 });
    });
    return () => {
      gone = true;
    };
  }, [settings.perfCardFilms]);

  const offerTabRef = useRef(activeId);
  useEffect(() => {
    const switched = offerTabRef.current !== activeId;
    offerTabRef.current = activeId;
    if (!switched) setSaveOffer((o) => (o?.tabId === activeId ? offerAfterNavigation(o) : o));
  }, [activeUrl, activeId, setSaveOffer]);

  useEffect(() => {
    // A Tor window never opens the panel; the setting is shared with the other windows.
    if (activeIsTor && windowMode !== 'tor' && settings.sidePanelOpen) {
      patchSettings({ sidePanelOpen: false, activeSideAppId: null });
    }
  }, [activeIsTor, windowMode, activeTabId, settings.sidePanelOpen, patchSettings]);

  useEffect(() => {
    void window.shell?.setDevtoolsEnabled?.(Boolean(settings.allowInspect));
  }, [settings.allowInspect]);

  useEffect(() => {
    if (!htmlFullscreen) return;
    toast(translate('chrome.escToExit'), { id: 'fullscreen', duration: 4000 });
    return () => dismissToast('fullscreen');
  }, [htmlFullscreen]);
}
