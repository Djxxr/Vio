'use strict';

const assert = require('node:assert/strict');
const { page } = require('../electron/windows/tab-ghost.cjs');
const moved = require('../electron/windows/moved-page.cjs');

// The title and the icon come from a page.
const html = page({
  title: '</span><script>alert(1)</script>',
  icon: 'https://tracker.example/x.png',
  thumb: 'data:image/png;base64,AA"><img src=x>',
  back: 'red;background:url(https://tracker.example)',
});
assert.ok(!/<script|tracker|<img/.test(html));
assert.match(
  page({ icon: 'data:image/png;base64,AAAA' }),
  /<img src="data:image\/png;base64,AAAA"/,
);

(async () => {
  const [src, target, stranger] = ['src', 'target', 'stranger'];
  moved.droppedOn(target, 5);
  assert.equal(await moved.dropPlace(src), null, 'nothing is dragged');

  moved.dragStarted(src, [target]);
  moved.droppedOn(stranger, 5);
  assert.equal(await moved.dropPlace(src), null, 'only a window of the same kind');
  setTimeout(() => moved.droppedOn(target, 7), 40);
  assert.deepEqual(await moved.dropPlace(src), { win: target, x: 7 });
  assert.equal(await moved.dropPlace(target), null, 'only the window that started it');
  assert.deepEqual(moved.dragEnded(target), []);
  assert.deepEqual(moved.dragEnded(src), [target]);
  assert.equal(await moved.dropPlace(src), null);
  console.log('tab-drag.test.cjs OK');
})();
