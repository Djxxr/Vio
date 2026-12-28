'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { profileFolder, FOLDER, OLD_FOLDER } = require('../electron/lib/profile-folder.cjs');

const place = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-profile-'));
  return { dir, now: path.join(dir, FOLDER), old: path.join(dir, OLD_FOLDER) };
};
const fill = (dir, text) => {
  fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Local State'), '{}');
  fs.writeFileSync(path.join(dir, 'history', 'visits.json'), text);
};
const read = (dir) => fs.readFileSync(path.join(dir, 'history', 'visits.json'), 'utf8');

let p = place();
assert.equal(profileFolder(p.dir), p.now, 'a new installation');

p = place();
fill(p.old, 'mine');
assert.equal(profileFolder(p.dir), p.now);
assert.equal(read(p.now), 'mine', 'everything moved');
assert.equal(fs.existsSync(p.old), false);
assert.equal(profileFolder(p.dir), p.now, 'and stays there');

p = place();
fill(p.old, 'old');
fill(p.now, 'new');
assert.equal(profileFolder(p.dir), p.now, 'two profiles: neither is touched');
assert.equal(read(p.old), 'old');
assert.equal(read(p.now), 'new');

p = place();
fill(p.old, 'mine');
fs.mkdirSync(p.now);
assert.equal(profileFolder(p.dir), p.now, 'an empty folder in the way');
assert.equal(read(p.now), 'mine');

p = place();
fill(p.old, 'mine');
fs.mkdirSync(p.now);
fs.writeFileSync(path.join(p.now, 'something'), 'x');
assert.equal(profileFolder(p.dir), p.old, 'a strange folder in the way');
assert.equal(read(p.old), 'mine');

if (process.platform !== 'win32') {
  p = place();
  fill(p.old, 'mine');
  fs.symlinkSync(`computer-${process.ppid}`, path.join(p.old, 'SingletonLock'));
  assert.equal(profileFolder(p.dir), p.old, 'the old version still runs');
}
console.log('profile-folder.test.cjs OK');
