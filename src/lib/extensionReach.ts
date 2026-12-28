/** Permissions worth a sentence, in the order of what they reveal. The rest says nothing to a person. */
const TOLD: Record<string, string> = {
  tabs: 'tabs',
  webNavigation: 'tabs',
  history: 'history',
  topSites: 'history',
  bookmarks: 'bookmarks',
  downloads: 'downloads',
  clipboardRead: 'clipboard',
  userScripts: 'scripts',
  management: 'management',
  notifications: 'notifications',
  geolocation: 'location',
  privacy: 'privacy',
  proxy: 'privacy',
  debugger: 'debugger',
  nativeMessaging: 'nativeApp',
};

export function extensionReach(reach: string[]) {
  const sites = new Set<string>();
  const permissions = new Set<string>();
  let everywhere = false;
  for (const p of reach) {
    const host = p === '<all_urls>' ? '*' : /^[^:]+:\/\/([^/]*)\//.exec(p)?.[1];
    if (host === undefined) {
      if (TOLD[p]) permissions.add(TOLD[p]);
    } else if (host === '*') everywhere = true;
    else if (host) sites.add(host.replace(/^\*\./, '').replace(/^www\./, ''));
  }
  return {
    everywhere,
    sites: [...sites].sort(),
    permissions: [...new Set(Object.values(TOLD))].filter((p) => permissions.has(p)),
  };
}

const NAMED: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

/** Must name keys like electron/extensions/shortcuts.cjs. */
export function shortcutFromEvent(
  e: Pick<globalThis.KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
): string {
  const key =
    /^Key([A-Z])$/.exec(e.code)?.[1] ??
    /^Digit(\d)$/.exec(e.code)?.[1] ??
    (/^(F\d+|Comma|Period|Space|Insert|Home|End|PageUp|PageDown)$/.test(e.code)
      ? e.code
      : NAMED[e.code]);
  if (!key || (e.ctrlKey && e.altKey)) return '';
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d/.test(key)) return '';
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key]
    .filter(Boolean)
    .join('+');
}
