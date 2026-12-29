import {
  DEFAULT_SETTINGS,
  useStore,
  type Bang,
  type Settings,
  type Shortcut,
  type SideApp,
  type StoreState,
} from '../store';
import { normalizeSettingsFields } from './persistMerge';

/** Paths and states of this computer. They never leave it, and never come from a file. */
const LOCAL = new Set([
  'downloadsFolder',
  'homeBgImage',
  'sidePanelOpen',
  'activeSideAppId',
  'torDaemonAutostart',
  'allowInspect',
  'perfHardwareAcceleration',
  'perfLinuxVideoDecode',
  'perfCardFilms',
]);
/** What a file made by someone else could use to weaken Vio. */
const PROTECTION = /^(privacy|adblock|tor|passwords|historyRetention$|searxUrl$)/;

export const ownSettings = () => {
  const { settings, bangs, shortcuts, sideApps } = useStore.getState();
  return {
    settings: Object.fromEntries(Object.entries(settings).filter(([key]) => !LOCAL.has(key))),
    bangs,
    shortcuts,
    sideApps,
  };
};

const isWeb = (url: unknown) => typeof url === 'string' && /^https?:\/\//i.test(url);
const rows = <T extends { url: string }>(value: unknown) =>
  Array.isArray(value) ? (value as T[]).filter((x) => x && isWeb(x.url)).slice(0, 200) : null;

/** Only known settings, of the type that Vio has for them. */
export function applySettings(raw: unknown, want: { settings: boolean; protection: boolean }) {
  const copy = raw as Partial<ReturnType<typeof ownSettings>> | null;
  if (!copy || typeof copy !== 'object') return;
  const now = useStore.getState().settings as unknown as Record<string, unknown>;
  const next: Record<string, unknown> = { ...now };
  for (const [key, was] of Object.entries(DEFAULT_SETTINGS)) {
    const value = (copy.settings as Record<string, unknown> | undefined)?.[key];
    if (value === undefined || LOCAL.has(key)) continue;
    if (!(PROTECTION.test(key) ? want.protection : want.settings)) continue;
    if (typeof value !== typeof was || Array.isArray(value) !== Array.isArray(was)) continue;
    next[key] = value;
  }
  next.onboardingDone = true;
  const patch: Partial<StoreState> = {
    settings: normalizeSettingsFields(next) as unknown as Settings,
  };
  if (want.settings) {
    const shortcuts = rows<Shortcut>(copy.shortcuts);
    const sideApps = rows<SideApp>(copy.sideApps);
    const bangs = rows<Bang>(copy.bangs);
    if (shortcuts) patch.shortcuts = shortcuts;
    if (sideApps?.length) patch.sideApps = sideApps;
    if (bangs?.length) patch.bangs = bangs;
  }
  useStore.setState(patch);
}
