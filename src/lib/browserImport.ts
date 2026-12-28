import { useStore } from '../store';
import { forgetSiteIcons } from './siteIcons';
import { suggestDomainLabel } from './url-display';
import type { ImportedBookmarks } from './bookmarkTree';

export type BrowserProfile = {
  id: string;
  browser: string;
  profile: string;
  many: boolean;
  extensions: boolean;
};
export type ImportChoice = { bookmarks?: boolean; history?: boolean; extensions?: boolean };
export type ImportAnswer = {
  ok: boolean;
  code?: 'gone' | 'busy' | 'failed';
  bookmarks?: ImportedBookmarks | null;
  extensions?: { id: string; name: string }[];
  history?: number;
  icons?: number;
};

export const profileName = (p: BrowserProfile) =>
  p.many ? `${p.browser} (${p.profile})` : p.browser;

/** A bookmark without a name shows only its icon on the bar, as it did before. */
export function addImportedBookmarks(data: ImportedBookmarks): number {
  return useStore.getState().mergeImportedBookmarks({
    folders: data.folders,
    bookmarks: data.bookmarks.map((b) =>
      b.title.trim() ? b : { ...b, title: suggestDomainLabel(b.url) || b.url, iconOnly: true },
    ),
  });
}

/** Everything but the extensions, which are installed one by one with `installExtensions`. */
export async function importFrom(
  id: string,
  what: ImportChoice,
): Promise<ImportAnswer & { added: number }> {
  const res = (await window.shell?.browserImportRun?.(id, what)) ?? { ok: false, code: 'failed' };
  const added = res.ok && res.bookmarks ? addImportedBookmarks(res.bookmarks) : 0;
  if (res.icons) forgetSiteIcons();
  return { ...res, added };
}

export async function installExtensions(
  list: { id: string; name: string }[],
  onStep: (name: string, index: number) => void,
): Promise<{ installed: number; failed: string[] }> {
  const have = new Set(
    ((await window.shell?.extensionsList?.())?.extensions ?? []).map((x: { id: string }) => x.id),
  );
  const failed: string[] = [];
  let installed = 0;
  for (const [i, ext] of list.entries()) {
    if (have.has(ext.id)) continue;
    onStep(ext.name, i);
    const res = await window.shell?.extensionsInstallStore?.(ext.id);
    if (res?.ok) installed += 1;
    else failed.push(ext.name);
  }
  return { installed, failed };
}
