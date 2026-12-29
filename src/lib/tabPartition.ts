import type { Tab } from '../store/types';
import { getWindowMode, getWindowPartition } from './windowBoot';

/** Fields every new tab must have in this window. */
export function newTabMode(tabs: Tab[]): Pick<Tab, 'mode' | 'partition'> {
  const win = getWindowMode();
  if (win === 'private') return { mode: 'private', partition: getWindowPartition() ?? undefined };
  if (win === 'tor') {
    return { mode: 'tor', partition: tabs.find((t) => t.mode === 'tor' && t.partition)?.partition };
  }
  return { mode: 'normal' };
}

/** Session for a tab's page, or null when the page must not load at all. */
export function tabPartition(tab: Pick<Tab, 'mode' | 'partition' | 'second'>): string | null {
  const win = getWindowMode();
  if (tab.mode === 'tor') return tab.partition || null;
  if (win === 'tor') return null;
  if (tab.mode === 'private' || win === 'private') {
    const partition = tab.partition || getWindowPartition();
    return partition && partition.startsWith('private-') ? partition : null;
  }
  return tab.second ? 'persist:second' : 'persist:main';
}
