// Word-level diff between the sentences of an edited pair (or group, when a
// sentence was split or merged). Returns segments per sentence so the UI can
// render each sentence on its own while the diff runs across the group.

import { Interner, lcsPairs } from './lcs.js';
import { tokenize, isSpace } from './tokens.js';

/**
 * @typedef {{ text: string, type: 'equal' | 'del' | 'ins' }} Segment
 * @param {string[]} leftTexts
 * @param {string[]} rightTexts
 * @returns {{ left: Segment[][], right: Segment[][] }}
 */
export function diffWords(leftTexts, rightTexts) {
  const L = stream(leftTexts);
  const R = stream(rightTexts);
  const interner = new Interner();
  const key = (t) => (isSpace(t) ? ' ' : t);
  const a = L.map((t) => interner.id(key(t.text)));
  const b = R.map((t) => interner.id(key(t.text)));
  let pairs = lcsPairs(a, b);
  pairs = dropTrivialRuns(pairs, L, R);

  const lEq = new Uint8Array(L.length);
  const rEq = new Uint8Array(R.length);
  for (const [i, j] of pairs) { lEq[i] = 1; rEq[j] = 1; }

  return {
    left: toSegments(L, lEq, 'del', leftTexts.length),
    right: toSegments(R, rEq, 'ins', rightTexts.length),
  };
}

function stream(texts) {
  const out = [];
  texts.forEach((t, si) => {
    if (si > 0) out.push({ text: ' ', sent: -1 });
    for (const tok of tokenize(t)) out.push({ text: tok, sent: si });
  });
  return out;
}

// An "equal" run of only whitespace or a lone punctuation mark sitting between
// two changes reads better as part of the change: "jumps over" -> "leapt over"
// rather than "jumps| |over".
function dropTrivialRuns(pairs, L, R) {
  if (pairs.length === 0) return pairs;
  const runs = [];
  let start = 0;
  for (let k = 1; k <= pairs.length; k++) {
    const contiguous = k < pairs.length &&
      pairs[k][0] === pairs[k - 1][0] + 1 && pairs[k][1] === pairs[k - 1][1] + 1;
    if (!contiguous) { runs.push([start, k]); start = k; }
  }
  const keep = [];
  for (const [s, e] of runs) {
    const [i0, j0] = pairs[s];
    const [i1, j1] = pairs[e - 1];
    const changedBefore = (i0 > 0 && !isPaired(pairs, s - 1, i0 - 1, 0)) || (j0 > 0 && !isPaired(pairs, s - 1, j0 - 1, 1));
    const changedAfter = (i1 < L.length - 1 && !isPaired(pairs, e, i1 + 1, 0)) || (j1 < R.length - 1 && !isPaired(pairs, e, j1 + 1, 1));
    let trivial = true;
    for (let k = s; k < e; k++) {
      const t = L[pairs[k][0]].text;
      if (!(isSpace(t) || (e - s <= 2 && /^[^\p{L}\p{N}]$/u.test(t) && t !== '.'))) { trivial = false; break; }
    }
    if (trivial && changedBefore && changedAfter) continue;
    for (let k = s; k < e; k++) keep.push(pairs[k]);
  }
  return keep;
}

// Whether index `idx` on `side` (0 = left, 1 = right) is the pair at pairs[k].
function isPaired(pairs, k, idx, side) {
  return k >= 0 && k < pairs.length && pairs[k][side] === idx;
}

function toSegments(tokens, eq, changedType, nSentences) {
  const out = Array.from({ length: nSentences }, () => []);
  tokens.forEach((t, i) => {
    if (t.sent < 0) return;
    const segs = out[t.sent];
    let type = eq[i] ? 'equal' : changedType;
    // Whitespace at the edge of a change stays neutral.
    if (type !== 'equal' && isSpace(t.text)) {
      const prevChanged = i > 0 && !eq[i - 1] && tokens[i - 1].sent === t.sent;
      const nextChanged = i < tokens.length - 1 && !eq[i + 1] && tokens[i + 1].sent === t.sent;
      if (!(prevChanged && nextChanged)) type = 'equal';
    }
    const last = segs[segs.length - 1];
    if (last && last.type === type) last.text += t.text;
    else segs.push({ text: t.text, type });
  });
  return out;
}
