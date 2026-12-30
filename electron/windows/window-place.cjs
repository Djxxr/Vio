'use strict';

/** How much of the bar with the tabs has to be on a screen, so that the window can be moved with the mouse. */
const GRIP = { width: 120, height: 24 };

const shared = (a, aSize, b, bSize) => Math.min(a + aSize, b + bSize) - Math.max(a, b);

/**
 * Where a window from the last time may open. A screen that was unplugged or made smaller would leave it
 * somewhere nobody can reach; then only the size is kept and the system chooses the place.
 */
function reachable(bounds, areas) {
  const width = Math.min(bounds.width, Math.max(...areas.map((a) => a.width)));
  const height = Math.min(bounds.height, Math.max(...areas.map((a) => a.height)));
  const { x, y } = bounds;
  const known = Number.isFinite(x) && Number.isFinite(y);
  const seen =
    known &&
    areas.some(
      (a) =>
        shared(x, bounds.width, a.x, a.width) >= GRIP.width &&
        shared(y, 40, a.y, a.height) >= GRIP.height,
    );
  if (!seen) return { width, height };
  return { x, y, width: bounds.width, height: bounds.height };
}

module.exports = { reachable };
