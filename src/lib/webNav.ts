import type { WebviewEl } from '../features/tabs/TabWebview';

/**
 * Whether a tab can go back and forward. Asking its webview stops the whole window until the main process
 * answers, so the answer is kept until the tab goes somewhere.
 */
const known = new Map<string, { back: boolean; forward: boolean }>();

export const forgetNav = (tabId: string) => void known.delete(tabId);

export function navOf(tabId: string, el: WebviewEl | null | undefined) {
  const old = known.get(tabId);
  if (old) return old;
  if (!el) return { back: false, forward: false };
  const now = { back: Boolean(el.canGoBack()), forward: Boolean(el.canGoForward()) };
  known.set(tabId, now);
  return now;
}
