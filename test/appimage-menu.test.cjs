'use strict';

/** The app menu entry of the AppImage: created, moved with the file, never taken from another Vio. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { addToMenu, entryTarget } = require('../electron/system/appimage-menu.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-menu-'));
const icon = path.join(__dirname, '..', 'build', 'vio-512.png');
const file = path.join(dir, 'applications', 'vio.desktop');
const appImage = path.join(dir, 'My $apps', 'Vio-0.2.1.AppImage');
fs.mkdirSync(path.dirname(appImage));
fs.writeFileSync(appImage, '');
const add = (p) => addToMenu({ appImage: p, icon, comment: 'Browser', dataDir: dir });
const target = () => entryTarget(fs.readFileSync(file, 'utf8'));

assert.equal(add(appImage), true);
assert.equal(target(), appImage);
assert.ok(fs.existsSync(path.join(dir, 'icons', 'hicolor', '512x512', 'apps', 'vio.png')));
assert.equal(add(appImage), false);

const other = path.join(dir, 'Vio-0.3.0.AppImage');
fs.writeFileSync(other, '');
assert.equal(add(other), false);
fs.rmSync(appImage);
assert.equal(add(other), true);
assert.equal(target(), other);
fs.rmSync(dir, { recursive: true });
console.log('appimage-menu.test.cjs OK');
