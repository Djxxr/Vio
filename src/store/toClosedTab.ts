import { t } from '../i18n/core';
import type { ClosedTab, Tab } from './types';
import { isTorTab } from './tabHelpers';
import { savedTabHistory } from '../lib/tabSessionHistory';

export function toClosedTab(tab: Tab, index: number): ClosedTab | null {
  if (isTorTab(tab)) return null;
  return {
    id: tab.id,
    url: tab.url,
    title: tab.title || t('tabs.untitled'),
    favicon: tab.favicon,
    pinned: Boolean(tab.pinned),
    second: tab.second,
    index,
    navHistory: savedTabHistory(tab.id) || tab.navHistory || null,
    closedAt: Date.now(),
  };
}
