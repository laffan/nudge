// The document's earlier versions, for Compare (components/compare/). A
// version is the whole text at a moment worth going back to:
//
// - when the document is opened, so "since I sat down" is always there;
// - just before a review, so the text the reviewer read can be compared
//   with what the writer made of its advice;
// - before a fresh burst of writing, once the last version is half an
//   hour old (the text as it stood, not after the first keystroke), for a
//   document that already has one;
// - when the writer saves one from the Compare window.
//
// A version is kept only when the text differs from the latest one. The
// first version is the original and is never pruned; of the rest, the
// newest 40 are kept, and fewer when they would pass 3 million characters
// between them, since they are saved inside the document's own file.
import type { NudgeDoc, Version } from "./types";

const KEEP = 40;
const MAX_CHARS = 3_000_000;
const AUTO_AFTER_MS = 30 * 60_000;

function prune(list: Version[]): Version[] {
  if (list.length <= 2) return list;
  const [first, ...rest] = list;
  let kept = rest.slice(-KEEP);
  let total = first.content.length + kept.reduce((n, v) => n + v.content.length, 0);
  while (kept.length > 1 && total > MAX_CHARS) {
    total -= kept[0].content.length;
    kept = kept.slice(1);
  }
  return [first, ...kept];
}

/** `doc` with its current text kept as a version, unless it is empty or
 *  the same as the latest. */
export function withVersion(doc: NudgeDoc, why: Version["why"], now = Date.now()): NudgeDoc {
  const versions = doc.versions ?? [];
  const content = doc.content;
  if (!content.trim()) return doc;
  const latest = versions[versions.length - 1];
  if (latest && latest.content === content) return doc;
  return { ...doc, versions: prune([...versions, { id: `ver-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, ts: now, content, why }]) };
}

/** Before an edit lands: keep the text as it stood if the latest version
 *  is old enough that this starts a new burst of writing. A new document's
 *  first version waits for a review, a save or its next opening, so its
 *  original isn't its first few keystrokes. */
export function beforeEdit(doc: NudgeDoc, now = Date.now()): NudgeDoc {
  const latest = doc.versions?.[doc.versions.length - 1];
  if (!latest || now - latest.ts < AUTO_AFTER_MS) return doc;
  return withVersion(doc, "auto", now);
}

export function originalVersion(doc: NudgeDoc): Version | null {
  return doc.versions?.[0] ?? null;
}

const WHY: Record<Version["why"], string> = {
  opened: "Opened",
  reviewed: "Reviewed",
  auto: "Before an edit",
  saved: "Saved",
};

/** "Reviewed · Today, 2:14 pm" */
export function versionLabel(v: Version, when: (ts: number) => string): string {
  return `${WHY[v.why]} · ${when(v.ts)}`;
}
