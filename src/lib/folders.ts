// Folder sources: a folder of the writer's files attached to a document.
// Nothing is copied in. The guide is given the folder's whole file list
// (path, size, date, a text file's first line) with every request, and a
// file's text only once the writer's request points to it, however
// loosely: by name, by subfolder, by theme, by date. The guide asks for
// those files with [[load:…]] markers (lib/ai/folderContext.ts); they are
// then kept open — their text goes with every request — until the writer
// puts them away from the folder's chip.
//
// In the app the folder is read where it is, through the Rust core
// (src-tauri/src/folders.rs), so its list stays current. In a plain
// browser a folder picked with the file input is held in memory for the
// session only.
import { open } from "@tauri-apps/plugin-dialog";
import { newId, updateCurrent } from "./documents";
import { extractPdf } from "./pdf/text";
import { toast } from "./store";
import { invoke, isTauri } from "./tauri";
import type { Source } from "./types";

export interface FolderEntry {
  path: string;
  size: number;
  modifiedMs: number;
  firstLine?: string;
}

export interface FolderListing {
  entries: FolderEntry[];
  truncated: boolean;
}

const TEXT_EXT = new Set(["md", "markdown", "txt", "text", "org", "tex", "rst", "csv", "tsv", "json", "html", "htm", "xml", "yaml", "yml", "fountain"]);

function ext(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") ? path.slice(dot + 1).toLowerCase() : "";
}

/** Whether the guide can read a file of the folder (text, Markdown, PDF). */
export function canRead(path: string): boolean {
  const e = ext(path);
  return e === "pdf" || TEXT_EXT.has(e);
}

/** Folders picked in a plain browser: their files, by path, for this session. */
const browserFolders = new Map<string, Map<string, File>>();

function baseName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

async function attach(title: string, path: string, files: number, id = newId("src")): Promise<void> {
  updateCurrent((d) => ({
    ...d,
    sources: [...d.sources, { id, kind: "folder", title, hasFile: false, folder: { path, files, loaded: [] }, addedMs: Date.now(), status: "ready" }],
  }));
  toast(`Attached the folder “${title}” (${files} file${files === 1 ? "" : "s"}). The guide opens its files when you ask it to.`);
}

/** In a plain browser (and wherever the native picker can't choose a
 *  folder): the file input, with every file of the folder held in memory. */
function pickInBrowser(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.setAttribute("webkitdirectory", "");
  input.onchange = () => {
    const list = Array.from(input.files ?? []);
    if (!list.length) return;
    const root = (list[0].webkitRelativePath || list[0].name).split("/")[0];
    const files = new Map<string, File>();
    for (const f of list) {
      const rel = (f.webkitRelativePath || f.name).split("/").slice(1).join("/") || f.name;
      if (!rel.split("/").some((p) => p.startsWith("."))) files.set(rel, f);
    }
    const id = newId("src");
    browserFolders.set(id, files);
    void attach(root, "", files.size, id);
  };
  input.click();
}

/** Ask for a folder and attach it to the open document. */
export async function pickFolder(): Promise<void> {
  if (!isTauri) return pickInBrowser();
  let path: string | null = null;
  try {
    const picked = await open({ directory: true, multiple: false, title: "Attach a folder" });
    path = typeof picked === "string" ? picked : null;
  } catch {
    return pickInBrowser();
  }
  if (!path) return;
  try {
    const listing = await invoke<FolderListing>("list_folder", { path });
    listings.set(path, { at: Date.now(), listing });
    await attach(baseName(path), path, listing.entries.length);
  } catch (e) {
    toast(`Could not read that folder: ${e}`, "error");
  }
}

const listings = new Map<string, { at: number; listing: FolderListing }>();
/** A list is taken again after this long, so new files are seen. */
const LIST_TTL_MS = 30_000;

/** The folder's files, from the cache when it's fresh. */
export async function folderListing(source: Source): Promise<FolderListing> {
  const path = source.folder?.path ?? "";
  if (!path) {
    const files = browserFolders.get(source.id);
    if (!files) return { entries: [], truncated: false };
    return {
      truncated: false,
      entries: [...files.entries()].map(([p, f]) => ({ path: p, size: f.size, modifiedMs: f.lastModified })),
    };
  }
  const hit = listings.get(path);
  if (hit && Date.now() - hit.at < LIST_TTL_MS) return hit.listing;
  const listing = await invoke<FolderListing>("list_folder", { path });
  listings.set(path, { at: Date.now(), listing });
  return listing;
}

const texts = new Map<string, string>();

/** The text of one of the folder's files (a PDF's pages run together). */
export async function folderFileText(source: Source, entry: FolderEntry): Promise<string> {
  const key = `${source.id}:${entry.path}:${entry.modifiedMs}`;
  const hit = texts.get(key);
  if (hit !== undefined) return hit;
  if (!canRead(entry.path)) return "(This kind of file can't be read: only text, Markdown and PDF files can.)";
  let bytes: ArrayBuffer;
  const path = source.folder?.path ?? "";
  if (path) bytes = await invoke<ArrayBuffer>("read_folder_file", { root: path, path: entry.path });
  else {
    const f = browserFolders.get(source.id)?.get(entry.path);
    if (!f) return "(This file is no longer available in this browser session.)";
    bytes = await f.arrayBuffer();
  }
  let text: string;
  if (ext(entry.path) === "pdf") {
    const { pages } = await extractPdf(bytes);
    text = pages.map((p, i) => `[page ${i + 1}]\n${p}`).join("\n\n").trim() || "(This PDF has no text layer.)";
  } else {
    text = new TextDecoder("utf-8").decode(bytes);
  }
  texts.set(key, text);
  return text;
}

/** Put away one of the files the guide has open (or all of them). */
export function unloadFolderFile(sourceId: string, path?: string): void {
  updateCurrent((d) => ({
    ...d,
    sources: d.sources.map((s) =>
      s.id === sourceId && s.folder ? { ...s, folder: { ...s.folder, loaded: path ? s.folder.loaded.filter((p) => p !== path) : [] } } : s,
    ),
  }));
}

export function forgetFolder(id: string): void {
  browserFolders.delete(id);
}
