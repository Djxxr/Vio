import { useStore } from '../store';
import { HOME_URL, TOR_HOME_URL } from '../store/constants';
import { isInternalPageUrl } from '../lib/tabNavigate';

/** Settings, history, bookmarks and the like are open. Their titles and buttons stand where a bar would float. */
export function useLibraryOpen(): boolean {
  return useStore((s) => {
    const url = s.tabs.find((tab) => tab.id === s.activeId)?.url ?? '';
    return isInternalPageUrl(url) && url !== HOME_URL && url !== TOR_HOME_URL;
  });
}
