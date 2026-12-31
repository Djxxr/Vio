import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'src/hooks/useSessionPersist.ts'), 'utf8');

assert.match(
  src,
  /pendingCrashRef/,
  'crash snapshot must be frozen in a ref (not re-loaded from disk on Accept)',
);
assert.match(src, /crashOfferRef\.current = true/, 'crash offer must arm the save-block flag');
// While the question is open, only the old tabs together with the new pages may be written.
assert.match(src, /waiting \? withPagesSince\(waiting, snap\) : snap/);
{
  const { withPagesSince } = await import('../src/lib/sessionSnapshot.ts');
  const saved = {
    activeId: 'a',
    tabs: [{ id: 'a', url: 'https://a.example/' }],
    closedTabs: [{ url: 'x' }],
  };
  const now = (urls) => ({
    activeId: 'n0',
    tabs: urls.map((url, index) => ({ id: 'n' + index, url, index })),
    groups: [],
    splits: [],
    closedTabs: [{ url: 'y' }],
  });
  assert.equal(
    withPagesSince(saved, now(['about:home'])),
    null,
    'an empty new tab changes nothing',
  );
  const out = withPagesSince(saved, now(['about:home', 'https://b.example/']));
  assert.deepEqual(
    out.tabs.map((t) => [t.url, t.index]),
    [
      ['https://a.example/', undefined],
      ['https://b.example/', 1],
    ],
  );
  assert.deepEqual(out.closedTabs, [{ url: 'y' }, { url: 'x' }]);
  assert.equal(out.activeId, 'a');
}
// The link that started Vio opens without waiting for the answer.
assert.match(src, /setCrashOffer\(true\);[^]{0,120}launchUrl/);

// Crash branch must not call setSessionReady(true) before the user chooses.
const crashBlock = src.slice(
  src.indexOf('status?.dirtyExit && saved?.tabs?.length'),
  src.indexOf("if (mode === 'session' && saved?.tabs?.length)"),
);
assert.ok(crashBlock.includes('setCrashOffer(true)'));
assert.ok(
  !crashBlock.includes('setSessionReady(true)'),
  'must not set sessionReady while showing crash offer (autosave would wipe tabs)',
);

assert.match(src, /acceptCrashRestore/, 'Accept handler exported');
assert.match(src, /declineCrashRestore/, 'Decline handler exported');
const acceptStart = src.indexOf('const acceptCrashRestore');
const acceptEnd = src.indexOf('const declineCrashRestore');
const acceptBody = src.slice(acceptStart, acceptEnd);
assert.ok(
  !/sessionMarkClean\s*\?/.test(acceptBody) && !/sessionMarkClean\s*\(/.test(acceptBody),
  'acceptCrashRestore must not call sessionMarkClean',
);

console.log('session-crash-restore.test.mjs: ok');
