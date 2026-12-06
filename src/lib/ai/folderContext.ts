// A folder source as the guide reads it: its whole file list, and the text
// of the files it has opened. Opening is the guide's own move: when the
// writer's request points into a folder ("my March notes", "the drafts in
// the interviews folder", "whatever I wrote about grading"), it answers
// with nothing but [[load:S:path]] markers. lib/ai/chat.ts catches that
// answer before the writer sees it, marks the files open on the document,
// and asks again with their text in the request (FOLDERS in prompts.ts).
import { canRead, folderFileText, folderListing, type FolderEntry } from "../folders";
import type { NudgeDoc, Source } from "../types";

/** Files a folder keeps open at most; the oldest is put away first. */
const MAX_OPEN = 12;

const LOAD = /\[\[load:(\d+):([^\]\n]+?)\]\]/g;

export interface LoadRequest {
  source: number;
  path: string;
}

export function parseLoads(text: string): LoadRequest[] {
  return [...text.matchAll(LOAD)].map((m) => ({ source: Number(m[1]), path: m[2].trim() }));
}

export function stripLoads(text: string): string {
  return text.replace(LOAD, "").replace(/\n{3,}/g, "\n\n").trim();
}

function size(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function day(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function entryLine(e: FolderEntry, open: boolean): string {
  const bits = [e.path, size(e.size), day(e.modifiedMs)];
  if (e.firstLine) bits.push(`“${e.firstLine}”`);
  if (!canRead(e.path)) bits.push("(can't be opened)");
  if (open) bits.push("(open)");
  return `- ${bits.filter(Boolean).join(" · ")}`;
}

/** The folder's section of the request: its list (cut to `listChars`)
 *  and the open files' text (sharing `textChars`). */
export async function folderSection(s: Source, n: number, listChars: number, textChars: number): Promise<string> {
  const loaded = new Set(s.folder?.loaded ?? []);
  let listing;
  try {
    listing = await folderListing(s);
  } catch (e) {
    return `## Source ${n}. Folder: ${s.title}\n\n(The folder can't be read just now: ${String(e)})`;
  }
  const lines: string[] = [];
  let used = 0;
  for (const [i, e] of listing.entries.entries()) {
    const line = entryLine(e, loaded.has(e.path));
    if (used + line.length > listChars) {
      lines.push(`- (… ${listing.entries.length - i} more files not listed)`);
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }
  if (listing.truncated) lines.push("- (… the folder has more files than can be listed)");
  const head = `## Source ${n}. Folder: ${s.title}\n\n${listing.entries.length} files. Each line: path · size · last modified · first line (text files).\n\n${lines.join("\n") || "(empty)"}`;

  const open = listing.entries.filter((e) => loaded.has(e.path));
  if (!open.length) return `${head}\n\nNo files of this folder are open.`;
  const each = Math.max(1500, Math.floor(textChars / open.length));
  const bodies: string[] = [];
  for (const e of open) {
    let text = "";
    try {
      text = await folderFileText(s, e);
    } catch (err) {
      text = `(Could not read this file: ${String(err)})`;
    }
    if (text.length > each) text = `${text.slice(0, each)}\n\n[… the rest of this file is not included …]`;
    bodies.push(`### Open file: ${e.path}\n\n${text}`);
  }
  return `${head}\n\n${bodies.join("\n\n")}`;
}

/** The files a [[load:…]] answer asks for, matched to the folders' lists
 *  (exactly, else ignoring case, else by the end of the path). */
export async function resolveLoads(doc: NudgeDoc, requests: LoadRequest[]): Promise<{ sourceId: string; path: string }[]> {
  const out: { sourceId: string; path: string }[] = [];
  for (const r of requests) {
    const s = doc.sources[r.source - 1];
    if (!s || s.kind !== "folder") continue;
    let entries: FolderEntry[] = [];
    try {
      entries = (await folderListing(s)).entries;
    } catch {
      continue;
    }
    const want = r.path.replace(/^\.?\//, "");
    const lower = want.toLowerCase();
    const hit =
      entries.find((e) => e.path === want) ??
      entries.find((e) => e.path.toLowerCase() === lower) ??
      entries.find((e) => e.path.toLowerCase().endsWith(`/${lower}`));
    if (hit && !out.some((o) => o.sourceId === s.id && o.path === hit.path)) out.push({ sourceId: s.id, path: hit.path });
  }
  return out;
}

/** `doc` with those files open, keeping each folder to MAX_OPEN. */
export function withOpened(doc: NudgeDoc, opened: { sourceId: string; path: string }[]): NudgeDoc {
  return {
    ...doc,
    sources: doc.sources.map((s) => {
      if (!s.folder) return s;
      const add = opened.filter((o) => o.sourceId === s.id).map((o) => o.path);
      if (!add.length) return s;
      const loaded = [...s.folder.loaded.filter((p) => !add.includes(p)), ...add].slice(-MAX_OPEN);
      return { ...s, folder: { ...s.folder, loaded } };
    }),
  };
}
