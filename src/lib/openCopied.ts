import { normalizeInput, useStore } from '../store';

/** Middle button on "+": the copied address or text opens in a new tab at once. */
export async function openCopied() {
  const { newTab, settings, bangs } = useStore.getState();
  let copied = '';
  try {
    copied = (await navigator.clipboard.readText()).trim();
  } catch {}
  // A copied page of text is not something to search for.
  if (!copied || copied.length > 2000) newTab();
  else newTab(normalizeInput(copied.replace(/\s+/g, ' '), settings, bangs));
}
