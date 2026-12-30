import { useStore } from '../store';
import { webContentsIdOf } from './tabWebview';

/** False when a page has changes that were not saved and the person wants to stay on it. */
export async function mayCloseTabs(tabIds: string[]): Promise<boolean> {
  const pages = tabIds.map(webContentsIdOf).filter((id) => id != null);
  if (!pages.length) return true;
  // A page must never become impossible to close.
  return (await window.shell?.tabsMayClose?.(pages).catch(() => true)) !== false;
}

/** What the user closes by hand. With its last tab the window goes too, unless the setting says no. */
export async function closeTabOrWindow(id: string) {
  if (!(await mayCloseTabs([id]))) return;
  const { tabs, settings, closeTab } = useStore.getState();
  if (!tabs.some((t) => t.id === id)) return;
  const last = tabs.length === 1;
  // Also when the window goes: the tab must not come back at the next start.
  closeTab(id);
  if (last && settings.closeWindowWithLastTab) window.close();
}

/** Several at once, with one question for all of them. */
export async function closeManyTabs(tabIds: string[], close: () => void) {
  if (await mayCloseTabs(tabIds)) close();
}
