// Longest common subsequence via Myers' O(ND) algorithm, linear-space
// ("middle snake") variant. Works on arrays of anything comparable with ===,
// so callers usually map strings to integer ids first for speed.
//
// Returns the matched index pairs [i, j] in ascending order.

export function lcsPairs(a, b) {
  const out = [];
  const max = a.length + b.length + 2;
  const vf = new Int32Array(2 * max + 4);
  const vb = new Int32Array(2 * max + 4);

  function middleSnake(a0, a1, b0, b1) {
    const n = a1 - a0;
    const m = b1 - b0;
    const delta = n - m;
    const odd = (delta & 1) !== 0;
    const dMax = Math.ceil((n + m) / 2);
    const off = dMax + 1;
    vf[off + 1] = 0;
    vb[off + 1] = 0;
    for (let d = 0; d <= dMax; d++) {
      // Forward pass.
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && vf[off + k - 1] < vf[off + k + 1])) x = vf[off + k + 1];
        else x = vf[off + k - 1] + 1;
        let y = x - k;
        const sx = x;
        const sy = y;
        while (x < n && y < m && a[a0 + x] === b[b0 + y]) { x++; y++; }
        vf[off + k] = x;
        const kb = delta - k;
        if (odd && kb >= -(d - 1) && kb <= d - 1 && x + vb[off + kb] >= n) {
          return [a0 + sx, b0 + sy, a0 + x, b0 + y];
        }
      }
      // Backward pass (on the reversed sequences).
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && vb[off + k - 1] < vb[off + k + 1])) x = vb[off + k + 1];
        else x = vb[off + k - 1] + 1;
        let y = x - k;
        const sx = x;
        const sy = y;
        while (x < n && y < m && a[a1 - 1 - x] === b[b1 - 1 - y]) { x++; y++; }
        vb[off + k] = x;
        const kf = delta - k;
        if (!odd && kf >= -d && kf <= d && x + vf[off + kf] >= n) {
          return [a1 - x, b1 - y, a1 - sx, b1 - sy];
        }
      }
    }
    // Unreachable for well-formed input.
    return null;
  }

  function dpFallback(a0, a1, b0, b1) {
    const n = a1 - a0;
    const m = b1 - b0;
    const t = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        t[i * (m + 1) + j] = a[a0 + i] === b[b0 + j]
          ? t[(i + 1) * (m + 1) + j + 1] + 1
          : Math.max(t[(i + 1) * (m + 1) + j], t[i * (m + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[a0 + i] === b[b0 + j]) { out.push([a0 + i, b0 + j]); i++; j++; }
      else if (t[(i + 1) * (m + 1) + j] >= t[i * (m + 1) + j + 1]) i++;
      else j++;
    }
  }

  function rec(a0, a1, b0, b1) {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) { out.push([a0, b0]); a0++; b0++; }
    let s = 0;
    while (a1 > a0 && b1 > b0 && a[a1 - 1] === b[b1 - 1]) { a1--; b1--; s++; }
    if (a0 < a1 && b0 < b1) {
      const snake = middleSnake(a0, a1, b0, b1);
      const stuck = !snake ||
        (snake[0] === a0 && snake[1] === b0 && snake[2] === a1 && snake[3] === b1) ||
        (snake[0] === a1 && snake[1] === b1) || (snake[2] === a0 && snake[3] === b0);
      if (stuck && (a1 - a0) * (b1 - b0) <= 4_000_000) {
        dpFallback(a0, a1, b0, b1);
      } else if (!stuck) {
        const [x, y, u, v] = snake;
        rec(a0, x, b0, y);
        for (let k = 0; k < u - x; k++) out.push([x + k, y + k]);
        rec(u, a1, v, b1);
      }
    }
    for (let k = 0; k < s; k++) out.push([a1 + k, b1 + k]);
  }

  rec(0, a.length, 0, b.length);
  return out;
}

/** Length of the LCS of two short integer arrays (rolling-row DP). */
export function lcsLength(a, b) {
  if (a.length === 0 || b.length === 0) return 0;
  if (a.length < b.length) { const t = a; a = b; b = t; }
  const m = b.length;
  let prev = new Uint16Array(m + 1);
  let cur = new Uint16Array(m + 1);
  for (let i = 0; i < a.length; i++) {
    const ai = a[i];
    for (let j = 0; j < m; j++) {
      cur[j + 1] = ai === b[j] ? prev[j] + 1 : (prev[j + 1] > cur[j] ? prev[j + 1] : cur[j]);
    }
    const t = prev; prev = cur; cur = t;
  }
  return prev[m];
}

/** Maps strings to small integer ids so sequences compare quickly. */
export class Interner {
  constructor() { this.map = new Map(); }
  id(s) {
    let v = this.map.get(s);
    if (v === undefined) { v = this.map.size; this.map.set(s, v); }
    return v;
  }
  ids(list) { return list.map((s) => this.id(s)); }
}
