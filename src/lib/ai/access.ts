// How much of the writer's material a reviewer actually had. The app knows
// what it sent: a long document goes with its middle left out, a long
// source is cut at its cap, and the on-device model gets passages rather
// than whole sources. What it can't know is what the model read, so the
// reviewer is asked to open its reply with the first and last three words
// of the document it received (REVIEW_ACCESS in prompts.ts). That line is
// taken out of the review here and checked against the document, and the
// result is kept with the review (Review.access) for the review bar to
// show: a quiet "read all of it" when everything checks out, and a notice
// naming what was missing otherwise.
//
// A long document also goes with an outline of its headings and the
// length of each section, so the reviewer can name chapters it was sent
// only part of.
import type { ReviewAccess } from "../types";

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

export function wordsOf(text: string): string[] {
  return text.match(WORD) ?? [];
}

function edge(text: string, from: "start" | "end", n = 3): string {
  const w = wordsOf(text);
  return (from === "start" ? w.slice(0, n) : w.slice(-n)).join(" ");
}

/** What the app sent of the document and the sources, before the reply. */
export interface Sent {
  words: number;
  omittedWords: number;
  first: string;
  last: string;
  sources: ReviewAccess["sources"];
}

export function sentDocument(content: string, omittedText: string): Omit<Sent, "sources"> {
  return {
    words: wordsOf(content).length,
    omittedWords: wordsOf(omittedText).length,
    first: edge(content, "start"),
    last: edge(content, "end"),
  };
}

/** A source the reviewer has only part of: where its text stops. */
export function cutSourceNote(text: string, pageCount: number | undefined): string {
  const pages = [...text.matchAll(/\[\[page (\d+)\]\]/g)];
  const lastPage = pages.length ? Number(pages[pages.length - 1][1]) : 0;
  return lastPage ? `read to page ${lastPage}${pageCount ? ` of ${pageCount}` : ""}` : "cut short";
}

const SEEN = /<<\s*seen\b([^>]*)>>/i;

/** The review without its <<seen …>> line, and what that line said. */
export function takeSeen(text: string): { content: string; first?: string; last?: string } {
  const m = SEEN.exec(text);
  if (!m) return { content: text };
  const attr = (name: string) => new RegExp(`${name}\\s*=\\s*["“]([^"”]*)["”]`, "i").exec(m[1])?.[1]?.trim();
  const content = (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/^\s+/, "");
  return { content, first: attr("first"), last: attr("last") };
}

/** A review as it streams: the <<seen …>> line hidden, including while it
 *  is still arriving. */
export function streamingVisible(text: string): string {
  const t = text.replace(/^\s+/, "");
  if (t.startsWith("<") && !t.includes(">>")) return "";
  return takeSeen(text).content;
}

/** Whether three reported words are the ones expected: two of the three
 *  in place will do, as a model may drop an apostrophe or a number. */
function agrees(said: string | undefined, actual: string): boolean {
  if (said === undefined) return false;
  const a = wordsOf(said.toLowerCase());
  const b = wordsOf(actual.toLowerCase());
  if (b.length === 0) return a.length === 0;
  let same = 0;
  for (let i = 0; i < b.length; i++) if (a[i] === b[i]) same++;
  return same >= Math.min(2, b.length);
}

/** The last words are compared from the end, so a reviewer that gave two
 *  words where three were asked for still lines up. */
function agreesAtEnd(said: string | undefined, actual: string): boolean {
  if (said === undefined) return false;
  const rev = (s: string) => wordsOf(s).reverse().join(" ");
  return agrees(rev(said), rev(actual));
}

export function checkAccess(sent: Sent, said: { first?: string; last?: string }): ReviewAccess {
  return {
    ...sent,
    saidFirst: said.first,
    saidLast: said.last,
    firstOk: agrees(said.first, sent.first),
    lastOk: agreesAtEnd(said.last, sent.last),
  };
}

export interface AccessSummary {
  /** "full": all of it, confirmed; otherwise something to tell the writer. */
  level: "full" | "limited";
  /** One line for the review's foot. */
  short: string;
  /** The particulars, one per line, for the notice. */
  details: string[];
}

const n = (x: number) => x.toLocaleString();

export function summarizeAccess(a: ReviewAccess): AccessSummary {
  const details: string[] = [];
  const reported = a.saidFirst !== undefined || a.saidLast !== undefined;
  if (a.omittedWords > 0) {
    details.push(
      `Your document is longer than a review sends: the reviewer had its first and last parts (${n(a.words - a.omittedWords)} of ${n(a.words)} words); about ${n(a.omittedWords)} words from the middle were left out, with an outline of the headings in their place.`,
    );
  }
  if (!reported) {
    details.push("The reviewer didn't confirm what it received, so it may not have read all of the document.");
  } else {
    if (!a.firstOk) details.push(`The reviewer gave the document's first words as “${a.saidFirst ?? ""}”; they are “${a.first}”.`);
    if (!a.lastOk) details.push(`The reviewer gave the document's last words as “${a.saidLast ?? ""}”; they are “${a.last}”. It may not have read to the end.`);
  }
  for (const s of a.sources) details.push(`Source ${s.n}, ${s.title}: ${s.limit}.`);
  if (details.length === 0) return { level: "full", short: `Read all ${n(a.words)} words`, details };
  const docOk = a.omittedWords === 0 && reported && a.firstOk && a.lastOk;
  const short = !docOk
    ? a.omittedWords > 0
      ? `Read ${n(a.words - a.omittedWords)} of ${n(a.words)} words`
      : "Couldn't confirm it read the whole document"
    : `Read all ${n(a.words)} words; ${a.sources.length === 1 ? "one source" : `${a.sources.length} sources`} in part`;
  return { level: "limited", short, details };
}

/** For a long document: its headings, in order, each with the length of
 *  its section, so a reviewer sent only part of it can still name its
 *  chapters. Empty when there are fewer than two headings. */
export function outlineOf(content: string): string {
  const lines = content.split("\n");
  const heads: { depth: number; title: string; words: number }[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (m) heads.push({ depth: m[1].length, title: m[2], words: 0 });
    else if (heads.length) heads[heads.length - 1].words += wordsOf(line).length;
  }
  if (heads.length < 2) return "";
  const top = Math.min(...heads.map((h) => h.depth));
  const rows = heads.map((h) => `${"  ".repeat(h.depth - top)}- ${h.title} (${n(h.words)} words)`);
  return `<outline>\nThe document's headings, in order, with the length of each section:\n${rows.join("\n")}\n</outline>`;
}
