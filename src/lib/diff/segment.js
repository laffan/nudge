// Splits prose into paragraphs and sentences, keeping character offsets into
// the original text so the UI can render the document exactly as written.
//
// This is a rule-based splitter rather than Intl.Segmenter on purpose: ICU's
// sentence rules differ between browsers and webviews (Chrome, Safari/WebKit,
// WebView2), and a diff needs the same split for the same text everywhere.

// Abbreviations that are almost never the end of a sentence.
const NEVER_END = new Set([
  'mr', 'mrs', 'ms', 'mx', 'dr', 'prof', 'sr', 'jr', 'st', 'mt', 'ft', 'vs', 'v',
  'e.g', 'i.e', 'cf', 'viz', 'al', 'fig', 'figs', 'eq', 'eqs', 'vol', 'vols', 'pp',
  'p', 'ch', 'sec', 'no', 'nos', 'approx', 'ca', 'c', 'gen', 'col', 'lt', 'sgt',
  'capt', 'cmdr', 'rev', 'hon', 'gov', 'sen', 'rep', 'pres', 'supt', 'messrs',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun',
  'dept', 'est', 'op', 'ed', 'eds', 'trans', 'ibid', 'ref', 'refs', 'appx',
]);

const TERMINATOR = /[.!?…]+/y;
const CLOSERS = /["'”’»)\]}*_]*/y;
const BLOCK_START = /^[ \t]*(?:[-*+•]\s|\d+[.)]\s|#{1,6}\s|>|\|)/;
const HEADING = /^[ \t]*#{1,6}\s/;

/**
 * @typedef {{ index: number, start: number, end: number, text: string, para: number, key: string }} Sentence
 * @typedef {{ index: number, start: number, end: number, sentences: number[] }} Paragraph
 * @typedef {{ text: string, paragraphs: Paragraph[], sentences: Sentence[] }} SegmentedDoc
 */

/** @returns {SegmentedDoc} */
export function segment(input) {
  const text = String(input ?? '').replace(/\r\n?/g, '\n');
  const paragraphs = [];
  const sentences = [];

  for (const [pStart, pEnd] of paragraphRanges(text)) {
    const para = { index: paragraphs.length, start: pStart, end: pEnd, sentences: [] };
    for (const [bStart, bEnd] of blockRanges(text, pStart, pEnd)) {
      for (const [sStart, sEnd] of sentenceRanges(text, bStart, bEnd)) {
        const s = {
          index: sentences.length,
          start: sStart,
          end: sEnd,
          text: text.slice(sStart, sEnd),
          para: para.index,
          key: '',
        };
        s.key = sentenceKey(s.text);
        para.sentences.push(s.index);
        sentences.push(s);
      }
    }
    if (para.sentences.length) paragraphs.push(para);
  }
  return { text, paragraphs, sentences };
}

/** Exact-match key: identical text apart from whitespace and line wrapping. */
export function sentenceKey(s) {
  return s.replace(/\s+/g, ' ').trim();
}

// Paragraphs are separated by one or more blank lines.
function paragraphRanges(text) {
  const out = [];
  const re = /\n[ \t]*\n\s*/g;
  let start = 0;
  let m;
  while ((m = re.exec(text))) {
    pushTrimmed(out, text, start, m.index);
    start = m.index + m[0].length;
  }
  pushTrimmed(out, text, start, text.length);
  return out;
}

// Inside a paragraph, single newlines are soft wraps, except before list
// items, headings, quotes and table rows, and after a heading.
function blockRanges(text, start, end) {
  const out = [];
  const lines = [];
  for (let ls = start; ls < end;) {
    let nl = text.indexOf('\n', ls);
    if (nl === -1 || nl > end) nl = end;
    lines.push([ls, nl]);
    ls = nl + 1;
  }
  let blockStart = start;
  for (let i = 0; i < lines.length - 1; i++) {
    const line = text.slice(lines[i][0], lines[i][1]);
    const next = text.slice(lines[i + 1][0], lines[i + 1][1]);
    if (HEADING.test(line) || BLOCK_START.test(next)) {
      pushTrimmed(out, text, blockStart, lines[i][1]);
      blockStart = lines[i + 1][0];
    }
  }
  pushTrimmed(out, text, blockStart, end);
  return out;
}

function sentenceRanges(text, start, end) {
  const out = [];
  let sStart = start;
  let i = start;
  while (i < end) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') { i++; continue; }
    TERMINATOR.lastIndex = i;
    const t = TERMINATOR.exec(text);
    let j = i + t[0].length;
    CLOSERS.lastIndex = j;
    j += CLOSERS.exec(text)[0].length;
    if (j > end) j = end;
    // A boundary needs whitespace after it (rules out decimals, URLs, "e.g.x").
    let k = j;
    while (k < end && (text[k] === ' ' || text[k] === '\t' || text[k] === '\n')) k++;
    if (k === j || k >= end) { i = j; continue; }
    if (isBoundary(text, sStart, i, t[0], k)) {
      pushTrimmed(out, text, sStart, j);
      sStart = k;
    }
    i = k;
  }
  pushTrimmed(out, text, sStart, end);
  return out;
}

function isBoundary(text, sStart, termAt, term, nextAt) {
  const next = text[nextAt];
  // The next sentence should start like a sentence.
  const startsLike = /[\p{Lu}\p{Lt}\p{N}"'“‘«(\[*_#>-]/u.test(next) ||
    /[^\p{L}\p{N}\s]/u.test(next) && !/[,;:]/.test(next);
  if (!startsLike) {
    // Lowercase after ! or ? is still a break in prose only rarely; keep together.
    return false;
  }
  if (term[0] !== '.' || term.length > 1) return true; // !, ?, …, "..."
  // Word just before the period.
  let w = termAt;
  while (w > sStart && !/[\s("'“‘(\[]/.test(text[w - 1])) w--;
  const word = text.slice(w, termAt);
  const bare = word.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, '');
  if (NEVER_END.has(bare)) {
    // "No. 5" / "p. 12" / "Fig. 3": keep. Titles before a name: keep.
    return false;
  }
  // Single initials ("J. R. R. Tolkien") and dotted acronyms mid-sentence
  // ("U.S. policy") don't end sentences; a dotted acronym before a capital may.
  if (/^\p{Lu}$/u.test(word)) return false;
  if (/^(?:\p{L}\.)+\p{L}$/u.test(word)) {
    // "U.S" + ". The" is ambiguous; treat as a boundary only if what follows
    // looks like a typical sentence opener.
    return /^(?:The|A|An|It|This|That|These|Those|He|She|They|We|I|In|On|But|And|So|However|Then)\b/.test(text.slice(nextAt, nextAt + 12));
  }
  return true;
}

function pushTrimmed(out, text, start, end) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end > start) out.push([start, end]);
}
