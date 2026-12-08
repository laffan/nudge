// Sentence alignment between two documents.
//
// 1. Segment both documents into sentences.
// 2. Anchor on sentences that are identical (apart from whitespace), using an
//    LCS over the whole sentence sequence.
// 3. Between two anchors, pair the leftover sentences as "edited" when they
//    share enough words, with a small dynamic program that keeps order and can
//    also pair one sentence with two (a split or a merge). Leftovers are
//    "removed" (left only) or "added" (right only).
// 4. A removed sentence that reappears verbatim elsewhere is linked as moved.
// 5. Edited pairs get a word-level diff.

import { segment } from './segment.js';
import { Interner, lcsPairs, lcsLength } from './lcs.js';
import { words } from './tokens.js';
import { diffWords } from './worddiff.js';

export const DEFAULT_OPTIONS = Object.freeze({
  /** Minimum similarity (0..1) for two sentences to count as an edit. */
  editThreshold: 0.4,
  /** Gaps larger than this many sentence pairs skip edit detection. */
  maxGapCells: 4_000_000,
  /** Shortest sentence (in characters) that can be linked as moved. */
  minMovedLength: 12,
});

/**
 * @typedef {'equal' | 'edited' | 'removed' | 'added'} OpType
 * @typedef {{
 *   type: OpType,
 *   left: number[],
 *   right: number[],
 *   similarity?: number,
 *   words?: { left: import('./worddiff.js').Segment[][], right: import('./worddiff.js').Segment[][] },
 *   movedTo?: number,
 * }} Op
 * @typedef {{
 *   left: import('./segment.js').SegmentedDoc,
 *   right: import('./segment.js').SegmentedDoc,
 *   ops: Op[],
 *   leftOp: Int32Array,
 *   rightOp: Int32Array,
 *   stats: { equal: number, edited: number, added: number, removed: number, moved: number },
 * }} DiffResult
 */

/** @returns {DiffResult} */
export function diffDocuments(leftText, rightText, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const left = segment(leftText);
  const right = segment(rightText);
  const ops = alignSentences(left.sentences, right.sentences, opts);
  linkMoves(ops, left.sentences, right.sentences, opts);

  for (const op of ops) {
    if (op.type === 'edited') {
      op.words = diffWords(
        op.left.map((i) => left.sentences[i].text),
        op.right.map((j) => right.sentences[j].text),
      );
    }
  }

  const leftOp = new Int32Array(left.sentences.length).fill(-1);
  const rightOp = new Int32Array(right.sentences.length).fill(-1);
  const stats = { equal: 0, edited: 0, added: 0, removed: 0, moved: 0 };
  ops.forEach((op, k) => {
    for (const i of op.left) leftOp[i] = k;
    for (const j of op.right) rightOp[j] = k;
    if (op.movedTo !== undefined) { if (op.type === 'removed') stats.moved++; return; }
    if (op.type === 'equal') stats.equal++;
    else if (op.type === 'edited') stats.edited++;
    else if (op.type === 'added') stats.added += op.right.length;
    else stats.removed += op.left.length;
  });

  return { left, right, ops, leftOp, rightOp, stats };
}

/** Aligns two sentence lists. Exported for testing. */
export function alignSentences(ls, rs, opts = DEFAULT_OPTIONS) {
  opts = { ...DEFAULT_OPTIONS, ...opts };
  const keys = new Interner();
  const anchors = lcsPairs(keys.ids(ls.map((s) => s.key)), keys.ids(rs.map((s) => s.key)));

  const vocab = new Interner();
  const lw = ls.map((s) => Int32Array.from(vocab.ids(words(s.text))));
  const rw = rs.map((s) => Int32Array.from(vocab.ids(words(s.text))));
  const sim = new Similarity(ls, rs, lw, rw, opts.editThreshold);

  const ops = [];
  let i = 0;
  let j = 0;
  for (const [ai, bj] of [...anchors, [ls.length, rs.length]]) {
    if (ai > i || bj > j) alignGap(i, ai, j, bj, sim, opts, ops);
    if (ai < ls.length) ops.push({ type: 'equal', left: [ai], right: [bj] });
    i = ai + 1;
    j = bj + 1;
  }
  return ops;
}

const SKIP_L = 1;
const SKIP_R = 2;
const P11 = 3;
const P12 = 4;
const P21 = 5;

function alignGap(i0, i1, j0, j1, sim, opts, ops) {
  const n = i1 - i0;
  const m = j1 - j0;
  if (n === 0 || m === 0 || n * m > opts.maxGapCells) {
    for (let i = i0; i < i1; i++) ops.push({ type: 'removed', left: [i], right: [] });
    for (let j = j0; j < j1; j++) ops.push({ type: 'added', left: [], right: [j] });
    return;
  }

  const W = m + 1;
  const score = new Float64Array((n + 1) * W);
  const move = new Uint8Array((n + 1) * W);
  const pairSim = new Float64Array((n + 1) * W);

  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      let best = -Infinity;
      let mv = 0;
      let bestSim = 0;
      // On ties prefer leaving the right side unpaired first, so after the
      // backtrack a removed sentence is listed before an added one.
      if (j > 0 && score[i * W + j - 1] > best) { best = score[i * W + j - 1]; mv = SKIP_R; }
      if (i > 0 && score[(i - 1) * W + j] > best) { best = score[(i - 1) * W + j]; mv = SKIP_L; }
      if (i > 0 && j > 0) {
        const p = sim.pair([i0 + i - 1], [j0 + j - 1]);
        if (p && score[(i - 1) * W + j - 1] + p.score > best) {
          best = score[(i - 1) * W + j - 1] + p.score; mv = P11; bestSim = p.sim;
        }
      }
      if (i > 0 && j > 1) {
        const p = sim.pair([i0 + i - 1], [j0 + j - 2, j0 + j - 1]);
        if (p && score[(i - 1) * W + j - 2] + p.score > best) {
          best = score[(i - 1) * W + j - 2] + p.score; mv = P12; bestSim = p.sim;
        }
      }
      if (i > 1 && j > 0) {
        const p = sim.pair([i0 + i - 2, i0 + i - 1], [j0 + j - 1]);
        if (p && score[(i - 2) * W + j - 1] + p.score > best) {
          best = score[(i - 2) * W + j - 1] + p.score; mv = P21; bestSim = p.sim;
        }
      }
      score[i * W + j] = best;
      move[i * W + j] = mv;
      pairSim[i * W + j] = bestSim;
    }
  }

  const out = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const mv = move[i * W + j];
    const s = pairSim[i * W + j];
    if (mv === SKIP_L) { out.push({ type: 'removed', left: [i0 + i - 1], right: [] }); i--; }
    else if (mv === SKIP_R) { out.push({ type: 'added', left: [], right: [j0 + j - 1] }); j--; }
    else if (mv === P11) { out.push({ type: 'edited', left: [i0 + i - 1], right: [j0 + j - 1], similarity: s }); i--; j--; }
    else if (mv === P12) { out.push({ type: 'edited', left: [i0 + i - 1], right: [j0 + j - 2, j0 + j - 1], similarity: s }); i--; j -= 2; }
    else { out.push({ type: 'edited', left: [i0 + i - 2, i0 + i - 1], right: [j0 + j - 1], similarity: s }); i -= 2; j--; }
  }
  out.reverse();
  ops.push(...out);
}

class Similarity {
  constructor(ls, rs, lw, rw, threshold) {
    this.ls = ls;
    this.rs = rs;
    this.lw = lw;
    this.rw = rw;
    this.threshold = threshold;
    this.lSorted = lw.map(sorted);
    this.rSorted = rw.map(sorted);
    this.cache = new Map();
  }

  /** Score for pairing these left sentences with these right sentences, or null. */
  pair(li, ri) {
    const k = li.join(',') + '|' + ri.join(',');
    if (this.cache.has(k)) return this.cache.get(k);
    const v = this.compute(li, ri);
    this.cache.set(k, v);
    return v;
  }

  compute(li, ri) {
    const a = concat(li.map((i) => this.lw[i]));
    const b = concat(ri.map((j) => this.rw[j]));
    const na = a.length;
    const nb = b.length;
    const short = Math.min(na, nb) <= 4;

    if (!short && li.length === 1 && ri.length === 1) {
      // Cheap upper bound before the LCS: the shared word count.
      const shared = intersectCount(this.lSorted[li[0]], this.rSorted[ri[0]]);
      if ((2 * shared) / (na + nb) < this.threshold) return null;
    }

    const common = lcsLength(a, b);
    let s = na + nb === 0 ? 0 : (2 * common) / (na + nb);
    if (short) {
      const lt = li.map((i) => this.ls[i].text).join(' ');
      const rt = ri.map((j) => this.rs[j].text).join(' ');
      s = Math.max(s, 0.9 * bigramDice(lt, rt));
    }
    if (s < this.threshold) return null;

    if (li.length + ri.length > 2) {
      // A split/merge must beat the best single pairing by a real margin, so a
      // brand-new neighbouring sentence isn't absorbed into an edit.
      const group = li.length > 1 ? li : ri;
      const other = li.length > 1 ? b : a;
      const ws = li.length > 1 ? this.lw : this.rw;
      const parts = group.map((g) => lcsLength(ws[g], other));
      const gain = common - Math.max(...parts);
      const minPart = Math.min(...group.map((g) => ws[g].length));
      if (gain < Math.max(1, 0.5 * minPart)) return null;
      return { sim: s, score: common + 0.3 };
    }
    return { sim: s, score: common + 0.5 };
  }
}

function linkMoves(ops, ls, rs, opts) {
  const added = new Map();
  ops.forEach((op, k) => {
    if (op.type !== 'added') return;
    const key = rs[op.right[0]].key;
    if (key.length < opts.minMovedLength) return;
    if (!added.has(key)) added.set(key, []);
    added.get(key).push(k);
  });
  ops.forEach((op, k) => {
    if (op.type !== 'removed') return;
    const list = added.get(ls[op.left[0]].key);
    if (!list || list.length === 0) return;
    const other = list.shift();
    op.movedTo = other;
    ops[other].movedTo = k;
  });
}

function sorted(arr) {
  return Int32Array.from(arr).sort();
}

function concat(arrays) {
  if (arrays.length === 1) return arrays[0];
  const out = new Int32Array(arrays.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrays) { out.set(a, o); o += a.length; }
  return out;
}

function intersectCount(a, b) {
  let i = 0;
  let j = 0;
  let c = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { c++; i++; j++; }
    else if (a[i] < b[j]) i++;
    else j++;
  }
  return c;
}

function bigrams(s) {
  const t = s.toLowerCase().replace(/\s+/g, ' ');
  const m = new Map();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function bigramDice(x, y) {
  const a = bigrams(x);
  const b = bigrams(y);
  let na = 0;
  let nb = 0;
  let both = 0;
  for (const v of a.values()) na += v;
  for (const [g, v] of b) { nb += v; both += Math.min(v, a.get(g) ?? 0); }
  return na + nb === 0 ? 0 : (2 * both) / (na + nb);
}
