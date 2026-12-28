import type { Bookmark, BookmarkFolder } from '../store/types';
import { BOOKMARKS_BAR_FOLDER_ID, BOOKMARKS_OTHER_FOLDER_ID } from '../store/constants';
import { folderEntries, type ImportedBookmarks } from './bookmarkTree';

const BAR_NAMES = new Set(['bookmarks bar', 'favorites bar', 'pasek zakładek', 'pasek ulubionych']);
const OTHER_NAMES = new Set(['other bookmarks', 'inne zakładki', 'pozostałe zakładki']);

/** `icons`: page address to its icon as a data address, when the file has them. */
export type HtmlImport = ImportedBookmarks & { icons: Map<string, string> };

function parseAddDate(a: Element): number {
  const n = parseInt(a.getAttribute('add_date') || '', 10);
  if (!Number.isFinite(n)) return Date.now();
  return n > 1e12 ? n : n * 1000;
}

export function parseNetscapeBookmarksHtml(html: string): HtmlImport {
  const out: HtmlImport = { folders: [], bookmarks: [], icons: new Map() };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let seq = 0;
  const rootOf = (h3: Element) => {
    const name = (h3.textContent || '').trim().toLowerCase();
    if (h3.getAttribute('personal_toolbar_folder') === 'true' || BAR_NAMES.has(name)) {
      return BOOKMARKS_BAR_FOLDER_ID;
    }
    if (h3.getAttribute('unfiled_bookmarks_folder') === 'true' || OTHER_NAMES.has(name)) {
      return BOOKMARKS_OTHER_FOLDER_ID;
    }
    return null;
  };
  const walk = (dl: Element, folderId: string, top: boolean) => {
    let at = 0;
    for (const dt of dl.querySelectorAll(':scope > dt, :scope > p > dt')) {
      const h3 = dt.querySelector(':scope > h3');
      const link = dt.querySelector(':scope > a');
      if (h3) {
        let id = top ? rootOf(h3) : null;
        if (!id) {
          id = `imp-${seq++}`;
          out.folders.push({ id, title: h3.textContent || '', parentId: folderId, at });
        }
        const nested = dt.querySelector(':scope > dl');
        if (nested) walk(nested, id, false);
      } else if (link) {
        const url = link.getAttribute('href') || '';
        if (!url || /^(javascript|data|place):/i.test(url)) continue;
        const icon = link.getAttribute('icon') || '';
        if (/^data:image\//i.test(icon)) out.icons.set(url, icon);
        out.bookmarks.push({
          title: link.textContent || '',
          url,
          folderId,
          createdAt: parseAddDate(link),
        });
        at += 1;
      }
    }
  };
  const root = doc.querySelector('dl');
  if (root) walk(root, BOOKMARKS_OTHER_FOLDER_ID, true);
  return out;
}

function esc(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderFolder(folders: BookmarkFolder[], bookmarks: Bookmark[], id: string): string {
  return folderEntries(folders, bookmarks, id)
    .map((e) => {
      if (e.kind === 'folder') {
        const inside = renderFolder(folders, bookmarks, e.folder.id);
        return `<DT><H3>${esc(e.folder.title)}</H3>\n<DL><p>\n${inside}\n</DL><p>`;
      }
      const { url, title, createdAt } = e.bookmark;
      const add = Math.floor(createdAt / 1000);
      return `<DT><A HREF="${esc(url)}" ADD_DATE="${add}">${esc(title || url)}</A>`;
    })
    .join('\n');
}

export function exportNetscapeBookmarksHtml(
  folders: BookmarkFolder[],
  bookmarks: Bookmark[],
  title = 'Bookmarks',
): string {
  const bar = folders.find((f) => f.id === BOOKMARKS_BAR_FOLDER_ID)?.title || 'Bookmarks bar';
  const body = `<DT><H3 PERSONAL_TOOLBAR_FOLDER="true">${esc(bar)}</H3>
<DL><p>
${renderFolder(folders, bookmarks, BOOKMARKS_BAR_FOLDER_ID)}
</DL><p>
${renderFolder(folders, bookmarks, BOOKMARKS_OTHER_FOLDER_ID)}`;
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>${esc(title)}</TITLE>
<H1>${esc(title)}</H1>
<DL><p>
${body}
</DL><p>`;
}
