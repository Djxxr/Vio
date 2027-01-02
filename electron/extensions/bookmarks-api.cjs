'use strict';

const { randomUUID } = require('node:crypto');

// chrome.bookmarks on the bookmarks of Vio.

/** More changes at once come from an import. Nobody wants to hear of each. */
const TOLD_MAX = 500;

function addBookmarks({ handle, router, bookmarks, bookmarksChanged }) {
  const { BAR_ID, OTHER_ID } = bookmarks;
  const permission = { permission: 'bookmarks' };
  // Extensions know the two main folders of Chrome by these names.
  const OUT = { [BAR_ID]: '1', [OTHER_ID]: '2' };
  const IN = { 1: BAR_ID, 2: OTHER_ID };
  const out = (id) => OUT[id] ?? id;
  const own = (id) => IN[id] ?? String(id);

  const parentOf = (x) => x.folderId ?? x.parentId ?? OTHER_ID;
  const isRoot = (f) => f.id === BAR_ID || f.id === OTHER_ID;
  const leaf = (b, index) => ({
    id: b.id,
    parentId: out(parentOf(b)),
    index,
    title: b.title,
    url: b.url,
    dateAdded: b.createdAt,
  });
  const folder = (data, f, index, deep) => ({
    id: out(f.id),
    parentId: isRoot(f) ? '0' : out(parentOf(f)),
    index,
    title: f.title,
    ...(deep ? { children: children(data, f.id, true) } : {}),
  });
  function children(data, id, deep) {
    if (id === '0')
      return [BAR_ID, OTHER_ID]
        .map((x) => data.folders.find((f) => f.id === x))
        .filter(Boolean)
        .map((f, i) => folder(data, f, i, deep));
    const folders = data.folders.filter((f) => !isRoot(f) && parentOf(f) === id);
    const items = data.bookmarks.filter((b) => parentOf(b) === id);
    return [
      ...folders.map((f, i) => folder(data, f, i, deep)),
      ...items.map((b, i) => leaf(b, folders.length + i)),
    ];
  }
  const root = (data, deep) => ({
    id: '0',
    title: '',
    ...(deep ? { children: children(data, '0', true) } : {}),
  });
  const node = (data, id, deep) => {
    if (id === '0') return root(data, deep);
    const found = data.folders.find((x) => x.id === id) || data.bookmarks.find((x) => x.id === id);
    if (!found) throw new Error("Can't find bookmark for id.");
    const parent = isRoot(found) ? '0' : parentOf(found);
    const place = children(data, parent, false).find((x) => x.id === out(id));
    return deep && place && !place.url ? folder(data, found, place.index, true) : place;
  };
  const save = (data) => {
    bookmarks.replaceAll(data);
    bookmarksChanged();
  };
  const copy = () => {
    const { bookmarks: b, folders } = bookmarks.getAll();
    return { bookmarks: [...b], folders: [...folders] };
  };
  const all = (data) => data.bookmarks.map((b) => leaf(b, 0));
  /** A folder with everything in it. */
  const inside = (data, id) => {
    const ids = new Set([id]);
    for (let size = 0; size !== ids.size;) {
      size = ids.size;
      for (const f of data.folders) if (!isRoot(f) && ids.has(parentOf(f))) ids.add(f.id);
    }
    return ids;
  };
  const methods = {
    getTree: () => [root(copy(), true)],
    getSubTree: (id) => [node(copy(), own(id), true)],
    getChildren: (id) => children(copy(), own(id), false),
    get: (ids) => [ids].flat().map((id) => node(copy(), own(id), false)),
    getRecent: (n) =>
      all(copy())
        .sort((a, b) => b.dateAdded - a.dateAdded)
        .slice(0, n),
    search: (query) => {
      const text = String(typeof query === 'string' ? query : query?.query || '').toLowerCase();
      return all(copy()).filter(
        (b) =>
          (!text || `${b.title} ${b.url}`.toLowerCase().includes(text)) &&
          (!query?.url || b.url === query.url) &&
          (!query?.title || b.title === query.title),
      );
    },
    create: ({ parentId, index, title = '', url } = {}) => {
      if (url && !/^(https?|file|ftp|about|chrome-extension):/i.test(url))
        throw new Error('Invalid URL.');
      const data = copy();
      const id = randomUUID();
      const wanted = parentId == null ? OTHER_ID : own(parentId);
      const parent = data.folders.some((f) => f.id === wanted) ? wanted : OTHER_ID;
      if (url) data.bookmarks.push({ id, title, url, folderId: parent, createdAt: Date.now() });
      else data.folders.push({ id, title, parentId: parent });
      if (index >= 0) place(data, id, parent, index);
      save(data);
      return node(data, id, false);
    },
    update: (given, { title, url } = {}) => {
      const id = own(given);
      const data = copy();
      const change = (x) =>
        x.id === id
          ? { ...x, ...(title != null ? { title } : {}), ...(url && x.url ? { url } : {}) }
          : x;
      node(data, id, false);
      data.bookmarks = data.bookmarks.map(change);
      data.folders = data.folders.map((f) => (isRoot(f) ? f : change(f)));
      save(data);
      return node(data, id, false);
    },
    move: (given, { parentId, index } = {}) => {
      const id = own(given);
      const data = copy();
      const now = node(data, id, false);
      if (isRoot({ id }) || id === '0') throw new Error("Can't modify the root bookmark folders.");
      const parent = own(parentId ?? now.parentId);
      if (!data.folders.some((f) => f.id === parent))
        throw new Error("Can't find parent bookmark for id.");
      if (inside(data, id).has(parent))
        throw new Error("Can't move a folder to itself or its descendant.");
      place(data, id, parent, index);
      save(data);
      return node(data, id, false);
    },
    remove: (given) => {
      const id = own(given);
      const data = copy();
      node(data, id, false);
      if (
        data.folders.some((f) => f.id === id) &&
        (isRoot({ id }) || children(data, id, false).length)
      ) {
        throw new Error("Can't remove non-empty folder (use recursive to force).");
      }
      data.bookmarks = data.bookmarks.filter((b) => b.id !== id);
      data.folders = data.folders.filter((f) => f.id !== id);
      save(data);
    },
    removeTree: (given) => {
      const id = own(given);
      const data = copy();
      node(data, id, false);
      if (isRoot({ id }) || id === '0') throw new Error("Can't modify the root bookmark folders.");
      const gone = inside(data, id);
      data.bookmarks = data.bookmarks.filter((b) => b.id !== id && !gone.has(parentOf(b)));
      data.folders = data.folders.filter((f) => !gone.has(f.id));
      save(data);
    },
  };

  /** Puts a bookmark or a folder among the others of `parent`. Folders come first in Vio. */
  function place(data, id, parent, index) {
    const list = data.folders.some((f) => f.id === id) ? 'folders' : 'bookmarks';
    const key = list === 'folders' ? 'parentId' : 'folderId';
    const moved = { ...data[list].find((x) => x.id === id), [key]: parent };
    const rest = data[list].filter((x) => x.id !== id);
    const beside = rest.filter((x) => !isRoot(x) && parentOf(x) === parent);
    const ahead =
      list === 'folders' ? 0 : children(data, parent, false).filter((x) => !x.url).length;
    const before = index >= 0 ? beside[Math.max(0, index - ahead)] : null;
    rest.splice(before ? rest.indexOf(before) : rest.length, 0, moved);
    data[list] = rest;
  }

  for (const [name, fn] of Object.entries(methods)) {
    handle(`bookmarks.${name}`, (_event, ...args) => fn(...args), permission);
  }

  const EVENTS = ['onCreated', 'onRemoved', 'onChanged', 'onMoved'];
  const tell = (name, ...args) => router.broadcastEvent(`bookmarks.${name}`, ...args);
  bookmarks.watch?.((before, after) => {
    if (!EVENTS.some((name) => router.listeners.get(`bookmarks.${name}`)?.length)) return;
    const listOf = (data) => new Map([...data.folders, ...data.bookmarks].map((x) => [x.id, x]));
    const [old, now] = [listOf(before), listOf(after)];
    const told = [];
    for (const [id, x] of old) {
      if (now.has(id) || old.has(parentOf(x)) !== now.has(parentOf(x))) continue;
      const { parentId, index } = node(before, id, false);
      told.push(['onRemoved', id, { parentId, index, node: node(before, id, false) }]);
    }
    for (const [id, x] of now) {
      const was = old.get(id);
      if (was === x) continue;
      if (!was) told.push(['onCreated', id, node(after, id, false)]);
      else if (!isRoot(x) && parentOf(was) !== parentOf(x)) {
        const [a, b] = [node(before, id, false), node(after, id, false)];
        const places = { parentId: b.parentId, index: b.index };
        told.push(['onMoved', id, { ...places, oldParentId: a.parentId, oldIndex: a.index }]);
      } else if (!isRoot(x) && (was.title !== x.title || was.url !== x.url))
        told.push(['onChanged', id, { title: x.title, ...(x.url ? { url: x.url } : {}) }]);
      if (told.length > TOLD_MAX) return;
    }
    for (const event of told) tell(...event);
  });
}

module.exports = { addBookmarks };
