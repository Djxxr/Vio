import { useStore } from '../store';

/** What the user closes by hand. With its last tab the window goes too, unless the setting says no. */
export function closeTabOrWindow(id: string) {
  const { tabs, settings, closeTab } = useStore.getState();
  const last = tabs.length === 1 && tabs[0].id === id;
  // Also when the window goes: the tab must not come back at the next start.
  closeTab(id);
  if (last && settings.closeWindowWithLastTab) window.close();
}
