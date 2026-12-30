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

/**
 * Gives the keyboard to the page of a tab, so that keys scroll it and a field that the page chose can be
 * typed into. `now` is for a change of the tab; otherwise somebody typing in Vio is left alone.
 */
export function focusPage(tabId: string, now = false) {
  requestAnimationFrame(() => {
    const page = webviewFor(tabId);
    const held = document.activeElement;
    if (!page || held?.closest('[role="dialog"], .perm-pop')) return;
    if (!now && held?.matches('input, textarea, select, webview, [contenteditable="true"]')) return;
    // From one page straight to another the keyboard would stay with neither.
    if (held !== page && held?.tagName === 'WEBVIEW') (held as HTMLElement).blur();
    page.focus();
  });
}
