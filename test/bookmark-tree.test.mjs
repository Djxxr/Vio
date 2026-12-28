/** Imported bookmarks keep folders, names and order, and a second import adds nothing. */
import assert from 'node:assert/strict';
import {
  folderEntries,
  foldersWithout,
  mergeBookmarks,
  placeEntry,
} from '../src/lib/bookmarkTree.ts';

const BAR = 'folder-bar';
const OTHER = 'folder-other';
let n = 0;
const newId = () => `n${n++}`;
const roots = [
  { id: BAR, title: 'Bar' },
  { id: OTHER, title: 'Other' },
];
const b = (title, url, folderId) => ({ title, url, folderId, createdAt: 1 });
const imported = {
  folders: [
    { id: 'imp-0', title: 'Work', parentId: BAR, at: 1 },
    { id: 'imp-1', title: 'Deep', parentId: 'imp-0', at: 0 },
  ],
  bookmarks: [
    b('A', 'https://a/', BAR),
    b('In', 'https://in/', 'imp-0'),
    b('B', 'https://b/', BAR),
    b('A again', 'https://a/', OTHER),
  ],
};
const look = (s, id) =>
  folderEntries(s.folders, s.bookmarks, id).map((e) =>
    e.kind === 'folder' ? `[${e.folder.title}]` : e.bookmark.title,
  );
const merge = (s) => mergeBookmarks(s, imported, [BAR, OTHER], newId);

const first = merge({ folders: roots, bookmarks: [] });
assert.equal(first.added, 4);
assert.deepEqual(look(first, BAR), ['A', '[Work]', 'B']);
assert.deepEqual(look(first, OTHER), ['A again']);
const work = first.folders.find((f) => f.title === 'Work');
assert.deepEqual(look(first, work.id), ['[Deep]', 'In']);

const again = merge(first);
assert.equal(again.added, 0);
assert.equal(again.folders.length, first.folders.length);
assert.equal(again.bookmarks.length, 4);

const renamed = {
  ...first,
  bookmarks: first.bookmarks.map((x) => ({ ...x, title: `${x.title}!` })),
};
assert.deepEqual(look(merge(renamed), BAR), ['A!', '[Work]', 'B!']);

// How older versions left an import: the bar's items without a folder, folders without a parent.
const broken = merge({
  folders: [...roots, { id: 'old', title: 'Work' }],
  bookmarks: [
    { ...b('A', 'https://a/'), id: 'x1' },
    { ...b('B', 'https://b/'), id: 'x2' },
    { ...b('In', 'https://in/', 'old'), id: 'x3' },
  ],
});
assert.equal(broken.added, 1);
assert.equal(broken.folders.filter((f) => f.title === 'Work').length, 1);
assert.deepEqual(look(broken, BAR), ['A', '[Work]', 'B']);

const own = merge({ folders: roots, bookmarks: [{ ...b('Mine', 'https://m/', BAR), id: 'm' }] });
assert.deepEqual(look(own, BAR), ['Mine', 'A', '[Work]', 'B']);

// Moving by hand: bookmarks and folders, inside one folder and between folders.
const idBy = (s, title) =>
  (s.bookmarks.find((x) => x.title === title) ?? s.folders.find((x) => x.title === title)).id;
const put = (s, title, parentId, before) =>
  placeEntry(s, idBy(s, title), parentId, before && idBy(s, before));

let s = put(first, 'B', BAR, 'A');
assert.deepEqual(look(s, BAR), ['B', 'A', '[Work]']);
s = put(s, 'Work', BAR, 'B');
assert.deepEqual(look(s, BAR), ['[Work]', 'B', 'A']);
s = put(s, 'A', BAR, 'Work');
assert.deepEqual(look(s, BAR), ['A', '[Work]', 'B']);
s = put(s, 'A', work.id, 'In');
assert.deepEqual(look(s, BAR), ['[Work]', 'B']);
assert.deepEqual(look(s, work.id), ['[Deep]', 'A', 'In']);
s = put(s, 'Deep', BAR, null);
assert.deepEqual(look(s, BAR), ['[Work]', 'B', '[Deep]']);
assert.equal(put(s, 'Work', work.id, null), null);
assert.equal(put(first, 'Work', idBy(first, 'Deep'), null), null);
assert.equal(put(s, 'B', BAR, 'B'), null);
assert.equal(s.bookmarks.length, first.bookmarks.length);
assert.equal(s.folders.length, first.folders.length);

const gone = first.bookmarks.find((x) => x.title === 'A' && x.folderId === BAR).id;
const left = {
  folders: foldersWithout(first.folders, first.bookmarks, gone),
  bookmarks: first.bookmarks.filter((x) => x.id !== gone),
};
assert.deepEqual(look(left, BAR), ['[Work]', 'B']);
console.log('bookmark-tree.test.mjs OK');
