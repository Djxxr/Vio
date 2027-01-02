import { t } from '../i18n/core';
import type { Bookmark, BookmarkFolder } from '../store';
import { BOOKMARKS_BAR_FOLDER_ID, BOOKMARKS_OTHER_FOLDER_ID } from '../store/constants';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function suggestFolderByDomain(
  url: string,
  bookmarks: Bookmark[],
  folders: BookmarkFolder[],
  fallbackId?: string,
): string | undefined {
  const host = hostOf(url);
  if (!host) return fallbackId;

  const counts = new Map<string, number>();
  for (const b of bookmarks) {
    if (!b.folderId) continue;
    if (hostOf(b.url) !== host) continue;
    counts.set(b.folderId, (counts.get(b.folderId) || 0) + 1);
  }
  let bestId: string | undefined;
  let bestN = 0;
  for (const [id, n] of counts) {
    if (n > bestN && folders.some((f) => f.id === id)) {
      bestId = id;
      bestN = n;
    }
  }
  return bestId ?? fallbackId;
}

/** The two folders that always exist were saved with a name in the language of that day. */
export function folderTitle(folder: BookmarkFolder): string {
  if (folder.id === BOOKMARKS_BAR_FOLDER_ID) return t('folders.bookmarksBar');
  if (folder.id === BOOKMARKS_OTHER_FOLDER_ID) return t('folders.otherBookmarks');
  return folder.title;
}

export function folderTitleById(folders: BookmarkFolder[], id: string | undefined): string {
  const folder = folders.find((f) => f.id === id);
  return folder ? folderTitle(folder) : '';
}
