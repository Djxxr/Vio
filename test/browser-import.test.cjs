'use strict';

/** Reading other browsers: profiles, bookmarks as they were, history and icons. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { listProfiles } = require('../electron/data/browser-profiles.cjs');
const { read } = require('../electron/data/browser-reader.cjs');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-imp-'));
const put = (rel, text) => {
  const file = path.join(home, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const db = (rel, sql) => {
  const d = new DatabaseSync(put(rel, ''));
  d.exec(sql);
  return d;
};
const png = (n) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, n, n, n, n]);
const now = Date.now();
const chromeUs = `${BigInt(now + 11644473600000) * 1000n}`;
const url = (name, u) => ({ type: 'url', name, url: u, date_added: chromeUs });

const chrome = '.config/google-chrome';
put(`${chrome}/Local State`, JSON.stringify({ profile: { info_cache: { Default: { name: 'Anna' } } } }));
put(
  `${chrome}/Default/Bookmarks`,
  JSON.stringify({
    roots: {
      bookmark_bar: {
        type: 'folder',
        children: [
          url('Mail', 'https://mail.example.com/'),
          {
            type: 'folder',
            name: 'Praca  i dom',
            children: [url('Sheet', 'https://docs.example.com/sheet'), url('js', 'javascript:1')],
          },
          url('', 'https://icon.example.com/'),
        ],
      },
      other: { type: 'folder', children: [url('Mail', 'https://mail.example.com/')] },
      synced: { type: 'folder', name: 'Mobile', children: [] },
    },
  }),
);
const hist = db(
  `${chrome}/Default/History`,
  'CREATE TABLE urls(url, title, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)',
);
hist.exec(`INSERT INTO urls VALUES ('https://a.example.com/','A',7,2,${chromeUs},0),
  ('https://old.example.com/','Old',1,0,1,0), ('https://hid.example.com/','H',1,0,${chromeUs},1)`);
hist.close();
const fav = db(
  `${chrome}/Default/Favicons`,
  `CREATE TABLE icon_mapping(page_url, icon_id INTEGER);
   CREATE TABLE favicon_bitmaps(id INTEGER PRIMARY KEY, icon_id INTEGER, width INTEGER, image_data BLOB)`,
);
const icon = (page, id, width) => {
  fav.prepare('INSERT INTO icon_mapping VALUES (?,?)').run(page, id);
  fav.prepare('INSERT INTO favicon_bitmaps(icon_id,width,image_data) VALUES (?,?,?)').run(id, width, png(id));
};
icon('https://docs.example.com/', 1, 16);
icon('https://docs.example.com/', 2, 32);
icon('https://docs.example.com/sheet', 3, 32);
fav.close();
const id = 'a'.repeat(32);
put(
  `${chrome}/Default/Extensions/${id}/1.0_0/manifest.json`,
  JSON.stringify({ name: '__MSG_appName__', default_locale: 'en', update_url: 'https://clients2.google.com/service/update2/crx' }),
);
put(`${chrome}/Default/Extensions/${id}/1.0_0/_locales/en/messages.json`, '{"appname":{"message":"Notes"}}');

put('.mozilla/firefox/profiles.ini', '[Install1]\nDefault=x\n\n[Profile0]\nName=main\nIsRelative=1\nPath=abc.main\n');
const ff = db(
  '.mozilla/firefox/abc.main/places.sqlite',
  `CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url, title, visit_count INTEGER, typed INTEGER, last_visit_date INTEGER, hidden INTEGER);
   CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title, guid, dateAdded INTEGER);
   INSERT INTO moz_places VALUES (1,'https://ff.example.com/','FF',3,1,${now * 1000},0);
   INSERT INTO moz_bookmarks VALUES (1,2,NULL,0,0,'','root________',1),(2,2,NULL,1,0,'menu','menu________',1),
    (3,2,NULL,1,1,'toolbar','toolbar_____',1),(4,2,NULL,3,1,'Books','x',1),(5,1,1,3,0,'First','y',1),
    (6,1,1,4,0,'Inside','z',1),(7,3,NULL,3,2,NULL,'s',1)`,
);

const env = {};
const found = listProfiles({ platform: 'linux', env, home });
assert.deepEqual(found.map((p) => `${p.browser} ${p.profile}`), ['Chrome Anna', 'Firefox main']);

const all = { bookmarks: true, history: true, icons: true, extensions: true };
const c = read({ profile: found[0], what: all, since: now - 1000 });
assert.deepEqual(
  c.bookmarks.bookmarks.map((b) => [b.title, b.folderId]),
  [['Mail', 'folder-bar'], ['Sheet', 'imp-0'], ['', 'folder-bar'], ['Mail', 'folder-other']],
);
assert.deepEqual(c.bookmarks.folders, [
  { id: 'imp-0', title: 'Praca  i dom', parentId: 'folder-bar', at: 1 },
]);
assert.ok(Math.abs(c.bookmarks.bookmarks[0].createdAt - now) < 5);
assert.deepEqual(c.history.map((h) => [h.url, h.visitCount]), [['https://a.example.com/', 7]]);
assert.ok(Math.abs(c.history[0].lastVisit - now) < 5);
const icons = c.icons.filter((i) => i.url.includes('docs')).map((i) => [i.host, i.data[8]]);
assert.deepEqual(icons, [[true, 2], [false, 3]]);
assert.deepEqual(c.extensions, [{ id, name: 'Notes' }]);

// Firefox is still running here: its database is open.
const f = read({ profile: found[1], what: all, since: 0 });
ff.close();
assert.deepEqual(f.bookmarks.bookmarks.map((b) => [b.title, b.folderId]), [['First', 'folder-bar'], ['Inside', 'imp-0']]);
assert.equal(f.bookmarks.folders[0].at, 1);
assert.equal(f.history[0].url, 'https://ff.example.com/');

put('AppData/Local/Google/Chrome/User Data/Profile 2/Bookmarks', '{}');
assert.equal(listProfiles({ platform: 'win32', env, home })[0].browser, 'Chrome');
fs.rmSync(home, { recursive: true, force: true });
console.log('browser-import.test.cjs OK');
