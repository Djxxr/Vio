import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { bindCommandHost, getCommands } = await import('../src/lib/commands.ts');
const { CHROME_SHORTCUTS } = await import('../src/lib/shortcutsRegistry.ts');
const { PRIVACY_LEVELS } = await import('../src/lib/privacyLevels.ts');

const commands = getCommands();
const known = new Set(CHROME_SHORTCUTS.map((d) => d.accelerator));
const seen = new Map();
for (const c of commands) {
  if (!c.shortcut) continue;
  assert.ok(known.has(c.shortcut), `${c.id} shows ${c.shortcut}, which does nothing`);
  assert.ok(!seen.has(c.shortcut), `${c.id} and ${seen.get(c.shortcut)} show the same keys`);
  seen.set(c.shortcut, c.id);
}
assert.equal(seen.get('Ctrl+Shift+N'), 'new-private-window');
assert.equal(seen.get('Shift+Alt+N'), 'new-tor-window');

// A protection level chosen from the command list must switch the protection, not only its name.
let patched = null;
bindCommandHost({ patchSettings: (p) => (patched = p) });
for (const level of ['strict', 'standard']) {
  commands.find((c) => c.id === `privacy-${level}`).run({});
  assert.deepEqual(patched, PRIVACY_LEVELS[level]);
}
assert.equal(PRIVACY_LEVELS.strict.privacyFingerprint, true);
assert.equal(PRIVACY_LEVELS.strict.privacyThirdPartyCookies, 'all');

console.log('commands.test.mjs: ok');
