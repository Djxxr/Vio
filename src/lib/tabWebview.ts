type Webview = HTMLElement & { getWebContentsId?: () => number };

export function webviewFor(tabId: string): Webview | null {
  return document.querySelector(`webview[data-tab-id="${CSS.escape(tabId)}"]`);
}

/** Null while the tab sleeps or shows a page of Vio itself. */
export function webContentsIdOf(tabId: string): number | null {
  try {
    const id = webviewFor(tabId)?.getWebContentsId?.();
    return typeof id === 'number' ? id : null;
  } catch {
    return null;
  }
}
