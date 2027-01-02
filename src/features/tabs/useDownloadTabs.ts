import { useEffect } from 'react';
import { isInternalPageUrl, titleForInternalUrl } from '../../lib/tabNavigate';
import { tabSessionBack, tabSessionPeekBack } from '../../lib/tabSessionHistory';
import { isPrivateTab, isTorTab, useStore } from '../../store';
import type { WebviewEl } from './TabWebview';

/** A link to a file opens a tab that stays empty. It goes away, or shows again what it showed before. */
export function useDownloadTabs(): void {
  useEffect(
    () =>
      window.shell?.onDownloadsOnly?.((webContentsId) => {
        const view = [
          ...document.querySelectorAll<HTMLElement & Partial<WebviewEl>>('webview'),
        ].find((el) => el.getWebContentsId?.() === webContentsId);
        const { tabs, updateTab, closeTab } = useStore.getState();
        const tab = tabs.find((t) => t.id === view?.dataset.tabId);
        if (!tab) return;
        const before = tabSessionPeekBack(tab.id);
        if (!before) return closeTab(tab.id, { skipClosedStack: true });
        if (!isInternalPageUrl(before)) return;
        tabSessionBack(tab.id);
        updateTab(tab.id, {
          url: before,
          title: titleForInternalUrl(before, isTorTab(tab), isPrivateTab(tab)),
        });
      }),
    [],
  );
}
