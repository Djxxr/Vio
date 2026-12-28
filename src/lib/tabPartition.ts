import type { Tab } from '../store/types';
import { getWindowMode, getWindowPartition } from './windowBoot';

/**
 * Fields every new tab must have in this window. A private window only has private tabs and
 * a Tor window only Tor tabs, whichever way the tab was opened (Ctrl+T, reopen, drop, …).
 */
export function newTabMode(tabs: Tab[]): Pick<Tab, 'mode' | 'partition'> {
  const win = getWindowMode();
  if (win === 'private') return { mode: 'private', partition: getWindowPartition() ?? undefined };
  if (win === 'tor') {
    return { mode: 'tor', partition: tabs.find((t) => t.mode === 'tor' && t.partition)?.partition };
  }
  return { mode: 'normal' };
}

/**
 * Session for a tab's page, or null when the page must not load at all. Fail closed: a tab
 * that does not match its window never falls back to the normal, persistent session.
 */
export function tabPartition(tab: Pick<Tab, 'mode' | 'partition'>): string | null {
  const win = getWindowMode();
  if (tab.mode === 'tor') return tab.partition || null;
  if (win === 'tor') return null;
  if (tab.mode === 'private' || win === 'private') {
    const partition = tab.partition || getWindowPartition();
    return partition && partition.startsWith('private-') ? partition : null;
  }
  return 'persist:main';
}
