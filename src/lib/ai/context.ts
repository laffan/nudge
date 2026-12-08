// Turning a document into a request: what the guide is told once (the
// instructions, the goal, the sources — the stable head of every request,
// which the providers cache) and what changes each turn (the document as
// it now stands, and for the on-device model the source passages that
// bear on the moment), which rides with the writer's latest message.
//
// Online, each source goes in whole (up to a generous cap). On the device
// the whole request has to fit a few thousand tokens, so the budget is
// shared out: instructions and goal first, then the writer's annotations,
// the document, the passages retrieved for this turn, and as much of the
// conversation as is left, newest first. A folder source gives its file
// list and the text of the files the guide has opened (folderContext.ts).
import type { NudgeDoc, Review, Source, ZoteroAnnotation } from "../types";
import { sourcePages } from "../sources";
import { markedText } from "../pdf/text";
import { cutSourceNote, outlineOf, sentDocument, type Sent } from "./access";
import { CITATIONS, DOC_REFS, FOLDERS, GUIDE, REVIEW_ACCESS, REVIEW_DISCUSS, REVIEW_SHARED, REVIEWER, SOURCES_LEFT_OUT, workingOnBlock } from "./prompts";
import { folderSection } from "./folderContext";
import { earlierReviewsBlock, parseReview, workingPoint } from "./reviews";
import { retrieve } from "./retrieval";

/** Rough characters per token for English prose. */
const CPT = 3.6;

export interface Built {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  /** For a review: what of the document and sources went with it. */
  sent?: Sent;
}

function annotationLines(list: ZoteroAnnotation[], maxChars: number): string {
  const lines: string[] = [];
  let used = 0;
  for (const a of list) {
    if (!a.text && !a.comment) continue;
    const where = a.pageLabel ? `p. ${a.pageLabel}` : a.pageIndex != null ? `p. ${a.pageIndex + 1}` : "";
    const quoted = a.text ? `“${a.text}”` : "";
    const comment = a.comment ? `${quoted ? " — " : ""}their comment: ${a.comment}` : "";
    const line = `  - ${where ? `${where}: ` : ""}${quoted}${comment}`;
    if (used + line.length > maxChars) {
      lines.push("  - (more annotations omitted)");
      break;
    }
    lines.push(line);
    used += line.length;
  }
  return lines.join("\n");
}

function sourceHead(s: Source, n: number, annotationChars: number): string {
  const bits = [`## Source ${n}. ${s.title}`];
  if (s.authors) bits.push(`- Authors: ${s.authors}`);
  if (s.year) bits.push(`- Year: ${s.year}`);
  if (s.pageCount) bits.push(`- Pages: ${s.pageCount}`);
  if (s.annotations?.length) {
    bits.push("- The writer's annotations in Zotero (what they highlighted, and what they said about it):");
    bits.push(annotationLines(s.annotations, annotationChars));
  }
  if (s.notes?.length) bits.push(`- The writer's notes on this work:\n${s.notes.map((t) => `  > ${t.replace(/\n/g, "\n  > ")}`).join("\n")}`);
  if (s.abstract) bits.push(`- Abstract: ${s.abstract}`);
  if (!s.hasFile) bits.push("- (No PDF: only the details above are available.)");
  return bits.join("\n");
}

/** A source's head for the on-device model; a folder's list and open
 *  files get a share of the budget of their own. */
async function localHead(s: Source, n: number, annotationChars: number, budget: number): Promise<string> {
  if (s.kind !== "folder") return sourceHead(s, n, annotationChars);
  return folderSection(s, n, Math.floor(budget * 0.1), Math.floor(budget * 0.2));
}

/** The document cut to `maxChars`, keeping its start and its end (where
 *  the writer is working), and what was left out of the middle. */
function documentCut(content: string, maxChars: number): { block: string; omitted: string } {
  let text = content.trim();
  let omitted = "";
  if (!text) text = "(Nothing written yet.)";
  else if (text.length > maxChars) {
    const head = Math.floor(maxChars * 0.3);
    const tail = text.length - (maxChars - head);
    omitted = text.slice(head, tail);
    text = `${text.slice(0, head)}\n\n[… middle of the document omitted …]\n\n${text.slice(tail)}`;
  }
  return { block: `<document>\n${text}\n</document>`, omitted };
}

/** The document as the guide sees it, cut to `maxChars`. */
function documentBlock(content: string, maxChars: number): string {
  return documentCut(content, maxChars).block;
}

function withContext(message: string, context: string): string {
  return `${context}\n\n${message}`;
}

/** The conversation as the guide reads it, with each review where it was
 *  made. A review is the reviewer's, not the guide's: it is passed on as
 *  something the writer shared. */
function asTurns(doc: NudgeDoc): Built["messages"] {
  const turns: { ts: number; role: "user" | "assistant"; content: string }[] = [
    ...doc.messages.map((m) => ({ ts: m.ts, role: m.role, content: m.content })),
    ...doc.reviews.map((r) => ({ ts: r.ts, role: "user" as const, content: `${REVIEW_SHARED}\n\n${r.content}` })),
  ];
  // Stable, so messages of the same moment keep their order.
  return turns.sort((a, b) => a.ts - b.ts).map(({ role, content }) => ({ role, content }));
}

/** What rides with the writer's latest message: their document, and the
 *  review point they're working on, if any. */
function turnContext(doc: NudgeDoc, docBlock: string): string {
  const w = workingPoint(doc);
  return w ? `${docBlock}\n\n${workingOnBlock(w.point.text)}` : docBlock;
}

interface ReviewHead {
  system: string;
  docChars: number;
  earlierChars: number;
  passageBlock: string;
  sources: Sent["sources"];
}

/** What a reviewer is told, for a review ("review") or for talking about
 *  one of its points ("discuss"). Online, the sources go in whole (to
 *  their caps); on the device, the passages that bear on the document.
 *  Without `withSources` (the Review button's menu), none of them. Notes
 *  which sources the reviewer has only part of (lib/ai/access.ts). */
async function reviewHead(
  doc: NudgeDoc,
  local: { nCtx: number; replyTokens: number } | null,
  withSources: boolean,
  role: "review" | "discuss",
): Promise<ReviewHead> {
  const ready = withSources ? doc.sources.filter((s) => s.status === "ready") : [];
  const anyText = ready.some((s) => s.hasFile && (s.chars ?? 0) > 0);
  const parts: string[] = [];
  const limits: Sent["sources"] = [];
  const noteLimit = (s: Source, limit: string) => limits.push({ n: doc.sources.indexOf(s) + 1, title: s.title, limit });
  let docChars = 60_000;
  let earlierChars = 30_000;
  let passageBlock = "";
  if (!local) {
    const budget = Math.max(60_000, Math.floor(400_000 / Math.max(1, ready.length)));
    for (const s of ready) {
      if (s.kind === "folder") {
        parts.push(await folderSection(s, doc.sources.indexOf(s) + 1, 40_000, 120_000));
        continue;
      }
      let body = "";
      if (s.hasFile) {
        const { text, truncated } = markedText(await sourcePages(s.id), Math.min(150_000, budget));
        body = text ? `\n\n${text}${truncated ? "\n\n[… the rest of this source is not included …]" : ""}` : "";
        if (!text) noteLimit(s, "no text could be read from its PDF");
        else if (truncated) noteLimit(s, cutSourceNote(text, s.pageCount));
      }
      parts.push(sourceHead(s, doc.sources.indexOf(s) + 1, 20_000) + body);
    }
  } else {
    const budget = Math.max(2000, (local.nCtx - local.replyTokens - 200) * CPT);
    const share = Math.floor((budget * 0.1) / Math.max(1, ready.length));
    for (const s of ready) parts.push(await localHead(s, doc.sources.indexOf(s) + 1, share, budget));
    docChars = Math.floor(budget * 0.4);
    earlierChars = Math.floor(budget * 0.12);
    const passages = anyText ? await retrieve(ready, `${doc.goal} ${doc.content}`.slice(0, 4000), Math.floor(budget * 0.2)) : [];
    if (passages.length) {
      passageBlock =
        "\n\n<passages>\nPassages from the sources that may bear on the draft:\n" +
        passages.map((p) => `Source ${p.sourceIndex}, [[page ${p.page}]]\n${p.text}`).join("\n\n") +
        "\n</passages>";
    }
    for (const s of ready) if (s.hasFile && s.kind !== "folder") noteLimit(s, "the on-device reviewer had passages from it, not the whole text");
  }
  const system = [
    role === "review" ? REVIEWER : REVIEW_DISCUSS,
    role === "review" ? REVIEW_ACCESS : "",
    DOC_REFS,
    anyText ? CITATIONS : "",
    ready.some((s) => s.kind === "folder") ? FOLDERS : "",
    `# The writer's goal\n\n${doc.goal.trim() || "(not stated)"}`,
    parts.length
      ? `# Sources\n\n${parts.join("\n\n---\n\n")}`
      : !withSources && doc.sources.length
        ? `# Sources\n\n${SOURCES_LEFT_OUT}`
        : "# Sources\n\nNo sources are attached.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { system, docChars, earlierChars, passageBlock, sources: limits };
}

/** The document as a reviewer reads it: cut to fit, with an outline of
 *  its headings when it has them, and a record of what was sent. */
function reviewedDocument(content: string, maxChars: number): { block: string; sent: Omit<Sent, "sources"> } {
  const { block, omitted } = documentCut(content, maxChars);
  const outline = outlineOf(content);
  return { block: outline ? `${block}\n\n${outline}` : block, sent: sentDocument(content, omitted) };
}

/** A review of the document against the goal. */
export async function buildReview(doc: NudgeDoc, local: { nCtx: number; replyTokens: number } | null, withSources: boolean): Promise<Built> {
  const head = await reviewHead(doc, local, withSources, "review");
  const { block, sent } = reviewedDocument(doc.content, head.docChars);
  // The earlier reviews ride with the draft rather than in the system
  // prompt, which stays the same from one review to the next and so stays
  // cached.
  const earlier = earlierReviewsBlock(doc, head.earlierChars);
  const ask = earlier ? "Review this draft against the goal, and against your earlier reviews." : "Review this draft against the goal.";
  return {
    system: head.system,
    messages: [{ role: "user", content: `${earlier ? `${earlier}\n\n` : ""}${block}${head.passageBlock}\n\n${ask}` }],
    sent: { ...sent, sources: head.sources },
  };
}

/** The writer talking with the reviewer about point `item` of `review`:
 *  the review as the reviewer's own reply to the draft it read, then the
 *  conversation about the point. The document as it now stands rides on
 *  the latest message when it has changed since. */
export async function buildPointChat(
  doc: NudgeDoc,
  review: Review,
  item: number,
  local: { nCtx: number; replyTokens: number } | null,
): Promise<Built> {
  const head = await reviewHead(doc, local, review.withSources !== false && doc.sources.length > 0, "discuss");
  const reviewed = (doc.versions ?? []).find((v) => v.id === review.versionId)?.content ?? doc.content;
  const changed = reviewed !== doc.content;
  // On the device there is room for one copy of the document: the latest.
  const first = local && changed ? "(The draft as it was then is left out here; it is given as it now stands below.)" : reviewedDocument(reviewed, head.docChars).block;
  const point = parseReview(review.content).points[item];
  const thread = review.threads?.[String(item)] ?? [];
  const messages: Built["messages"] = [
    { role: "user", content: `${first}${head.passageBlock}\n\nReview this draft against the goal.` },
    { role: "assistant", content: review.content },
    ...thread.map((m) => ({ role: m.role, content: m.content })),
  ];
  const opening = messages[2];
  if (opening?.role === "user" && point) opening.content = `About point ${point.n} of your review (“${point.title}”):\n\n${opening.content}`;
  const last = messages[messages.length - 1];
  if (changed && last.role === "user" && messages.length > 2) {
    last.content = withContext(last.content, `My document as it now stands:\n${documentBlock(doc.content, head.docChars)}`);
  }
  return { system: head.system, messages };
}

/** For Anthropic and OpenAI: whole sources, cached between turns. */
export async function buildOnline(doc: NudgeDoc): Promise<Built> {
  const sourceBudget = Math.max(60_000, Math.floor(400_000 / Math.max(1, doc.sources.length)));
  const parts: string[] = [];
  for (const [i, s] of doc.sources.entries()) {
    if (s.status !== "ready") continue;
    if (s.kind === "folder") {
      parts.push(await folderSection(s, i + 1, 60_000, Math.min(300_000, sourceBudget * 2)));
      continue;
    }
    let body = "";
    if (s.hasFile) {
      const { text, truncated } = markedText(await sourcePages(s.id), Math.min(150_000, sourceBudget));
      body = text ? `\n\n${text}${truncated ? "\n\n[… the rest of this source is not included …]" : ""}` : "\n\n(This PDF has no text layer.)";
    }
    parts.push(sourceHead(s, i + 1, 20_000) + body);
  }
  const folders = doc.sources.some((s) => s.kind === "folder");
  const system = [
    GUIDE,
    DOC_REFS,
    doc.sources.some((s) => s.kind !== "folder" && s.status === "ready") ? CITATIONS : "",
    folders ? FOLDERS : "",
    `# The writer's goal\n\n${doc.goal.trim() || "(not stated)"}`,
    parts.length ? `# Sources\n\n${parts.join("\n\n---\n\n")}` : "# Sources\n\nNo sources are attached.",
  ]
    .filter(Boolean)
    .join("\n\n");
  const messages = asTurns(doc);
  const last = messages[messages.length - 1];
  if (last?.role === "user") last.content = withContext(last.content, turnContext(doc, documentBlock(doc.content, 60_000)));
  return { system, messages };
}

/** For the on-device model: everything within `nCtx` tokens, leaving room
 *  for the reply. */
export async function buildLocal(doc: NudgeDoc, nCtx: number, replyTokens: number): Promise<Built> {
  const budget = Math.max(2000, (nCtx - replyTokens - 200) * CPT);
  const ready = doc.sources.filter((s) => s.status === "ready");
  const share = Math.floor((budget * 0.15) / Math.max(1, ready.length));
  const heads = await Promise.all(ready.map((s) => localHead(s, doc.sources.indexOf(s) + 1, share, budget)));
  const anyText = ready.some((s) => s.hasFile && (s.chars ?? 0) > 0);
  const system = [
    GUIDE,
    DOC_REFS,
    anyText ? CITATIONS : "",
    ready.some((s) => s.kind === "folder") ? FOLDERS : "",
    `# The writer's goal\n\n${doc.goal.trim() || "(not stated)"}`,
    heads.length ? `# Sources\n\n${heads.join("\n\n")}` : "# Sources\n\nNo sources are attached.",
  ]
    .filter(Boolean)
    .join("\n\n");

  let left = budget - system.length;
  const docBlock = turnContext(doc, documentBlock(doc.content, Math.max(800, Math.floor(budget * 0.22))));
  left -= docBlock.length;

  // Passages that bear on the moment: the goal and the latest exchange.
  const recent = doc.messages.slice(-3).map((m) => m.content).join(" ");
  const passages = anyText
    ? await retrieve(ready, `${doc.goal} ${recent}`.slice(0, 2000), Math.max(0, Math.floor(Math.min(left * 0.5, budget * 0.3))))
    : [];
  let passageBlock = "";
  if (passages.length) {
    const sorted = [...passages].sort((a, b) => a.sourceIndex - b.sourceIndex || a.page - b.page);
    passageBlock =
      "<passages>\nPassages from the sources that may bear on this turn:\n" +
      sorted.map((p) => `Source ${p.sourceIndex}, [[page ${p.page}]]\n${p.text}`).join("\n\n") +
      "\n</passages>";
    left -= passageBlock.length;
  }

  // The conversation, newest first, while it fits (the goal itself is
  // already in the system prompt).
  const turns = asTurns(doc);
  const kept: Built["messages"] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (i > 0 && left - t.content.length < 0 && kept.length >= 2) break;
    kept.unshift(t);
    left -= t.content.length;
  }
  // Start on a user turn, as chat formats expect.
  while (kept.length > 1 && kept[0].role !== "user") kept.shift();
  const last = kept[kept.length - 1];
  if (last?.role === "user") last.content = withContext(last.content, [docBlock, passageBlock].filter(Boolean).join("\n\n"));
  return { system, messages: kept };
}
