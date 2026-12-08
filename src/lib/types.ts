// The shapes everything shares. A document is the unit of work: its goal,
// the conversation that drew the writing out, the writing itself, and the
// sources attached to it. It is stored whole as JSON by the Rust core
// (src-tauri/src/storage.rs), which reads only id, title, goal, dates and
// content from it.

export type Provider = "local" | "anthropic" | "openai";

/** The features that use AI, each with a service and model of its own
 *  (Settings → AI → Uses, after Snorkle's). */
export type UseId = "chat" | "review";

export interface UseChoice {
  provider: Provider;
  /** The model's id, or for "local" the GGUF's file name. */
  model: string;
}

export type ZoteroOpenIn = "column" | "zoteroHelper";

export interface Settings {
  zoteroApiKey: string;
  zoteroLibraryId: string;
  zoteroLibraryType: "user" | "group";
  /** Where a source from Zotero opens (its chip, a citation of it): the
   *  source viewer column, or the Zotero Helper app (lib/zoteroHelper.ts). */
  zoteroOpenIn: ZoteroOpenIn;
  uses: Partial<Record<UseId, UseChoice>>;
  /** Before uses: the one provider and its models. Read to fill `uses` in
   *  for settings saved then (lib/settings.ts `choiceFor`). */
  provider: Provider;
  anthropicModel: string;
  openaiModel: string;
  /** The keys never come back from the Rust core once saved (these stay
   *  empty here); `KeyStatus` says which are. */
  anthropicApiKey: string;
  openaiApiKey: string;
  /** The default on-device model (Settings → Offline model): the file name
   *  of a GGUF in the models folder. Used when the network is gone, and
   *  first for a use set to On-device. */
  localModel: string;
  effort: "low" | "medium" | "high";
  offlineFallback: boolean;
  localContext: number;
}

/** Which API keys are saved in the Rust core. */
export interface KeyStatus {
  anthropic: boolean;
  openai: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
}

/** A highlight, underline or note the writer made in Zotero's reader. */
export interface ZoteroAnnotation {
  key: string;
  type: string; // highlight | underline | note | image | ink | text
  color: string;
  text: string;
  comment: string;
  pageLabel: string;
  /** 0-based page in the PDF, from the annotation's position. */
  pageIndex: number | null;
  /** Its boxes on that page, in PDF points: [x1, y1, x2, y2] each. */
  rects?: number[][];
  sortIndex: string;
}

/** A folder attached as a source (lib/folders.ts): its files are listed
 *  for the guide, and read only when the writer's request points to them. */
export interface FolderInfo {
  /** Where it is on this computer; empty for a folder held only in this
   *  browser session (the stand-in backend). */
  path: string;
  /** Files in it when last listed. */
  files: number;
  /** The files the guide has opened, by path within the folder: their
   *  text goes with every request until the writer puts them away. */
  loaded: string[];
}

export interface Source {
  id: string;
  kind: "pdf" | "zotero" | "folder";
  title: string;
  authors?: string;
  year?: string;
  /** Whether a PDF of it is stored on this device. */
  hasFile: boolean;
  fileName?: string;
  pageCount?: number;
  /** Characters of text extracted from it. */
  chars?: number;
  abstract?: string;
  zotero?: { itemKey: string; attachmentKey?: string };
  annotations?: ZoteroAnnotation[];
  /** The Zotero item's notes, as plain text. */
  notes?: string[];
  folder?: FolderInfo;
  addedMs: number;
  status: "reading" | "ready" | "error";
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  ts: number;
  /** "kickoff": the message that opens a conversation (the goal), shown
   *  as the goal card. "review": how reviews were kept before they had a
   *  list of their own (NudgeDoc.reviews); moved there when the document
   *  is opened. */
  kind?: "kickoff" | "review";
  provider?: Provider;
  model?: string;
  usage?: Usage;
  costUsd?: number;
}

/** What a reviewer had of the writer's material (lib/ai/access.ts): what
 *  the app sent, and the first and last words of the document the reviewer
 *  reported back, checked against it. */
export interface ReviewAccess {
  /** Words in the document, and how many were left out of its middle. */
  words: number;
  omittedWords: number;
  /** The document's own first and last three words. */
  first: string;
  last: string;
  /** What the reviewer said they were (missing when it didn't say). */
  saidFirst?: string;
  saidLast?: string;
  firstOk: boolean;
  lastOk: boolean;
  /** Sources it had only part of, or none of the text of. */
  sources: { n: number; title: string; limit: string }[];
}

/** A review of the document against its goal (the Review button), shown
 *  in the bar under the goal. It is the reviewer's, not the guide's: the
 *  guide reads it as something the writer shared, at the point in the
 *  conversation it was made (lib/ai/context.ts). */
export interface Review {
  id: string;
  ts: number;
  content: string;
  provider?: Provider;
  model?: string;
  usage?: Usage;
  costUsd?: number;
  /** Its points the writer has marked complete, by position in its list
   *  (lib/ai/reviews.ts). */
  done: number[];
  /** Its points the writer has chosen to ignore (folded in the list, with
   *  Revisit), by position. Missing on reviews from before Ignore. */
  ignored?: number[];
  /** Whether the reviewer was given the attached sources (missing on
   *  reviews from before it could be left out: they were). */
  withSources?: boolean;
  /** How much of the document and sources it had (missing on reviews from
   *  before this was checked). */
  access?: ReviewAccess;
  /** The version holding the text it read (lib/versions.ts). */
  versionId?: string;
  /** The writer's conversations with the reviewer about its points, by
   *  the point's position in the list (ReviewThread.tsx). */
  threads?: Record<string, ChatMessage[]>;
}

/** The document's text as it stood at a moment worth going back to, for
 *  Compare (lib/versions.ts): when it was opened, before a review, before
 *  a fresh burst of writing, or when the writer saved one. */
export interface Version {
  id: string;
  ts: number;
  content: string;
  why: "opened" | "reviewed" | "auto" | "saved";
}

/** The review point the writer is working on (Work on this). */
export interface Working {
  reviewId: string;
  item: number;
}

/** A conversation put aside when the goal changed (Save & reset chat),
 *  with the goal it was for; the writer can go back to it. */
export interface ChatSnapshot {
  id: string;
  /** Written by the model from how the goal changed, until renamed. */
  name: string;
  /** Still being named. */
  naming?: boolean;
  ts: number;
  goal: string;
  messages: ChatMessage[];
  reviews: Review[];
  working: Working | null;
}

export interface NudgeDoc {
  id: string;
  title: string;
  /** Renamed by hand — so the goal no longer names it. */
  titled: boolean;
  goal: string;
  createdMs: number;
  updatedMs: number;
  /** The writer's document, as Markdown. */
  content: string;
  messages: ChatMessage[];
  reviews: Review[];
  working: Working | null;
  /** Review with the attached sources (the Review button's menu). */
  reviewSources: boolean;
  /** Where this document's conversation goes, when the writer has moved it
   *  with Use Local / Use APIs under the composer; otherwise Settings →
   *  AI → Chat decides (lib/settings.ts `chatChoice`). */
  chatService?: "local" | "online";
  sources: Source[];
  costUsd: number;
  /** Oldest first; the first is the original (lib/versions.ts). */
  versions: Version[];
  /** Earlier conversations, newest first (missing on documents from
   *  before Save & reset chat). */
  snapshots?: ChatSnapshot[];
}

export interface DocSummary {
  id: string;
  title: string;
  goal: string;
  createdMs: number;
  updatedMs: number;
  words: number;
}

/** What the source viewer shows: a source, a page, maybe a passage. */
export interface ViewerTarget {
  sourceId: string;
  page: number;
  quote?: string;
  /** Changes on every request, so asking for the same place again
   *  scrolls back to it. */
  nonce: number;
}

export type StreamEvent =
  | { type: "status"; message: string }
  | { type: "delta"; text: string }
  | { type: "done"; usage: Usage; model: string; stop: string };
