import { t } from '../i18n/core';
import { DEFAULT_BANGS, type Bang } from './bangs';

/**
 * Default bangs with labels in the current UI language. bangs.ts stays import-free
 * (tests load it directly in node), so the localized copy lives here.
 */
export function localizedDefaultBangs(): Bang[] {
  return DEFAULT_BANGS.map((b) => {
    if (b.key === 'm' || b.key === 'maps') return { ...b, label: t('defaults.maps') };
    if (b.key === 'tr') return { ...b, label: t('defaults.translateTo', { lang: 'EN' }) };
    if (b.key === 'trpl') return { ...b, label: t('defaults.translateTo', { lang: 'PL' }) };
    return { ...b };
  });
}
