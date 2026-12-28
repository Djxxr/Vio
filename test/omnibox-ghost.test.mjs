import assert from 'node:assert/strict';
import {
  completesAfterInput,
  ghostNavigateUrl,
  matchOmniboxGhost,
  normalizeGhostFill,
  topSiteFill,
} from '../src/lib/omniboxGhost.ts';

assert.equal(normalizeGhostFill('https://www.youtube.com/'), 'youtube.com');
assert.equal(normalizeGhostFill('www.Google.com'), 'Google.com');

assert.equal(matchOmniboxGhost('you', 'youtube.com'), 'tube.com');
assert.equal(matchOmniboxGhost('YOU', 'youtube.com'), 'tube.com');
assert.equal(matchOmniboxGhost('you', 'https://www.youtube.com'), 'tube.com');

assert.equal(matchOmniboxGhost('your', 'youtube.com'), '');

assert.equal(matchOmniboxGhost('yo', 'youtube.com'), 'utube.com');

assert.equal(matchOmniboxGhost('', 'youtube.com'), '');
assert.equal(matchOmniboxGhost('you tube', 'youtube.com'), '');
assert.equal(matchOmniboxGhost('!g', 'youtube.com'), '');
assert.equal(matchOmniboxGhost('https://you', 'youtube.com'), '');

assert.equal(completesAfterInput('insertText', 3, 3), true);
assert.equal(completesAfterInput('insertText', 1, 3), false, 'typing in the middle');
assert.equal(completesAfterInput('deleteContentBackward', 3, 3), false, 'Backspace');
assert.equal(completesAfterInput('insertFromPaste', 3, 3), false, 'paste');
assert.equal(completesAfterInput(undefined, 3, 3), false);

assert.equal(topSiteFill('YOU'), 'youtube.com');
assert.equal(topSiteFill(''), null);
assert.equal(topSiteFill('youtube.com'), null);

assert.equal(ghostNavigateUrl('you', 'youtube.com'), 'https://youtube.com');
assert.equal(ghostNavigateUrl('youtube.com', 'youtube.com'), 'https://youtube.com');

console.log('omnibox-ghost.test.mjs: ok');
