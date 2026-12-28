import { BOOKMARKS_BAR_FOLDER_ID, BOOKMARKS_OTHER_FOLDER_ID } from '../store/constants';
import type { ImportedBookmarks } from './bookmarkTree';

type ChromeNode = {
  type?: string;
  name?: string;
  url?: string;
  date_added?: string;
  children?: ChromeNode[];
};

const CHROME_EPOCH_MS = 11644473600000;

/** The `Bookmarks` file of a Chromium browser, picked by hand. */
export function parseChromeBookmarksJson(text: string): ImportedBookmarks {
  const out: ImportedBookmarks = { folders: [], bookmarks: [] };
  let roots: Record<string, ChromeNode | undefined>;
  try {
    roots = JSON.parse(text).roots ?? {};
  } catch {
    return out;
  }
  let seq = 0;
  const walk = (nodes: ChromeNode[], folderId: string) => {
    let at = 0;
    for (const n of nodes) {
      if (n.children) {
        const id = `imp-${seq++}`;
        out.folders.push({ id, title: n.name ?? '', parentId: folderId, at });
        walk(n.children, id);
      } else if (n.url && !/^(javascript|data):/i.test(n.url)) {
        const added = Number(n.date_added) / 1000 - CHROME_EPOCH_MS;
        out.bookmarks.push({
          title: n.name ?? '',
          url: n.url,
          folderId,
          createdAt: added > 0 ? Math.round(added) : Date.now(),
        });
        at += 1;
      }
    }
  };
  walk(roots.bookmark_bar?.children ?? [], BOOKMARKS_BAR_FOLDER_ID);
  const synced = roots.synced?.children?.length ? [roots.synced] : [];
  walk([...(roots.other?.children ?? []), ...synced], BOOKMARKS_OTHER_FOLDER_ID);
  return out;
}
