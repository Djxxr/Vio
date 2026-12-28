import { interpolate } from './interpolate';
import { lookup } from './lookup';
import type { Dict, TParams, UiLocale, UiLocaleSetting } from './types';
import en from './locales/en.json';
import pl from './locales/pl.json';

export type { UiLocale, UiLocaleSetting, TParams } from './types';

const CATALOGS: Record<UiLocale, Dict> = {
  pl: pl as Dict,
  en: en as Dict,
};

/** Polish system language -> Polish UI; anything else -> English. */
export function detectSystemLocale(): UiLocale {
  try {
    const langs =
      typeof navigator !== 'undefined'
        ? [...(navigator.languages || []), navigator.language].filter(Boolean)
        : [];
    return langs.length && /^pl(?:[-_]|$)/i.test(String(langs[0])) ? 'pl' : 'en';
  } catch {
    return 'en';
  }
}

export function resolveUiLocale(setting: UiLocaleSetting | string | null | undefined): UiLocale {
  if (setting === 'pl' || setting === 'en') return setting;
  return detectSystemLocale();
}

let runtimeLocale: UiLocale = detectSystemLocale();

export function getUiLocale(): UiLocale {
  return runtimeLocale;
}

export function setUiLocale(locale: UiLocale): void {
  runtimeLocale = locale === 'pl' ? 'pl' : 'en';
  // Each component calls this. Setting even the same value makes the browser style the window again.
  if (typeof document !== 'undefined' && document.documentElement.lang !== runtimeLocale) {
    document.documentElement.lang = runtimeLocale;
  }
}

export function catalogFor(locale: UiLocale): Dict {
  return CATALOGS[locale] || CATALOGS.en;
}

export function translate(locale: UiLocale, key: string, params?: TParams): string {
  const primary = lookup(catalogFor(locale), key);
  if (primary != null) return interpolate(primary, params);
  if (locale !== 'en') {
    const fallback = lookup(catalogFor('en'), key);
    if (fallback != null) {
      if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
        console.warn(`[i18n] missing ${locale}: ${key}`);
      }
      return interpolate(fallback, params);
    }
  }
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    console.warn(`[i18n] missing key: ${key}`);
  }
  return key;
}

export function t(key: string, params?: TParams): string {
  return translate(runtimeLocale, key, params);
}

export function flattenKeys(dict: Dict, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(dict)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.push(path);
    else if (v && typeof v === 'object') out.push(...flattenKeys(v as Dict, path));
  }
  return out;
}

export { CATALOGS };
