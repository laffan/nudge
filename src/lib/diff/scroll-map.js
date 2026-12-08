// Pure math for synced scrolling (no DOM, so it is unit-tested).
//
// Each aligned sentence pair gives two anchor points (top of both, bottom of
// both) in content coordinates. Between anchors we interpolate linearly, so
// a long added passage on one side makes the other side slow down instead of
// drifting out of step.

/**
 * Builds a monotonic piecewise-linear map from left offsets to right offsets.
 * @param {Array<[number, number]>} points [leftY, rightY] pairs, any order
 * @param {number} leftHeight total scrollable content height of the left pane
 * @param {number} rightHeight same for the right pane
 */
export function buildMap(points, leftHeight, rightHeight) {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const xs = [0];
  const ys = [0];
  for (const [x, y] of sorted) {
    if (x > xs[xs.length - 1] && y > ys[ys.length - 1] && x < leftHeight && y < rightHeight) {
      xs.push(x);
      ys.push(y);
    }
  }
  xs.push(Math.max(leftHeight, xs[xs.length - 1] + 1));
  ys.push(Math.max(rightHeight, ys[ys.length - 1] + 1));
  return { xs, ys };
}

/** Interpolates v through (from -> to). Both arrays strictly increasing. */
export function interpolate(v, from, to) {
  if (v <= from[0]) return to[0];
  const last = from.length - 1;
  if (v >= from[last]) return to[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (from[mid] <= v) lo = mid; else hi = mid;
  }
  const t = (v - from[lo]) / (from[hi] - from[lo]);
  return to[lo] + t * (to[hi] - to[lo]);
}

/**
 * Where the other pane should scroll to.
 *
 * The line we keep aligned slides down the viewport as you scroll (top of the
 * viewport at the start, bottom at the end), so both panes can always reach
 * their first and last lines.
 *
 * @param {{ scrollTop: number, viewport: number, content: number }} src
 * @param {{ viewport: number, content: number }} dst
 * @param {number[]} from anchor offsets in the source pane
 * @param {number[]} to matching anchor offsets in the other pane
 */
export function syncedScrollTop(src, dst, from, to) {
  const srcMax = src.content - src.viewport;
  const dstMax = dst.content - dst.viewport;
  if (dstMax <= 0) return 0;
  const progress = srcMax > 0 ? Math.min(1, Math.max(0, src.scrollTop / srcMax)) : 0;
  const ref = src.scrollTop + src.viewport * progress;
  const mapped = interpolate(ref, from, to);
  // Solve T + viewport * (T / dstMax) = mapped for T.
  const t = (mapped * dstMax) / dst.content;
  return Math.min(dstMax, Math.max(0, t));
}
