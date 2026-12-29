'use strict';

// Whatever goes wrong during a save, the old file or the new one is there, whole.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeAtomicSync, writeAtomic } = require('../electron/lib/atomic-write.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-atomic-'));
const file = path.join(dir, 'deep', 'a.json');
const read = () => fs.readFileSync(file, 'utf8');

writeAtomicSync(file, 'one', { mode: 0o600 });
assert.equal(read(), 'one');
if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);

const { renameSync, fsyncSync } = fs;
fs.fsyncSync = () => {
  throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
};
assert.throws(() => writeAtomicSync(file, 'two'), /disk full/);
fs.fsyncSync = fsyncSync;
assert.equal(read(), 'one', 'a full disk keeps the old data');

fs.renameSync = () => {
  throw Object.assign(new Error('held'), { code: 'EPERM' });
};
writeAtomicSync(file, 'three');
fs.renameSync = renameSync;
assert.equal(read(), 'three', 'a held file is still written');

(async () => {
  await writeAtomic(file, 'four');
  assert.equal(read(), 'four');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['a.json'], 'nothing left behind');
  // Data of the user must not be written straight into its file.
  const root = path.join(__dirname, '..', 'electron');
  const direct =
    /writeFileSync\((storePath|storeFile|configPath|bootPath|archivePath|visitsPath)\(\)/;
  for (const name of fs.readdirSync(root, { recursive: true }))
    if (String(name).endsWith('.cjs'))
      assert.ok(!direct.test(fs.readFileSync(path.join(root, name), 'utf8')), String(name));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('atomic-write.test.cjs: ok');
})();
