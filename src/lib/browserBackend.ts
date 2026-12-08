// A stand-in for the Rust core when the interface runs in a plain browser:
// documents and settings in localStorage, PDFs in memory, and a scripted
// guide in place of a model. It exists so the UI can be developed and
// tested without the native shell; inside the app it is never called.
import type { DocSummary, KeyStatus, Settings, StreamEvent } from "./types";

const LS = "nudge-browser-";
const files = new Map<string, ArrayBuffer>();

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(LS + key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(LS + key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the stand-in just forgets
  }
}

const DEFAULT_SETTINGS: Settings = {
  zoteroApiKey: "",
  zoteroLibraryId: "",
  zoteroLibraryType: "user",
  zoteroOpenIn: "column",
  uses: {},
  provider: "local",
  anthropicApiKey: "",
  openaiApiKey: "",
  anthropicModel: "claude-opus-5-5",
  openaiModel: "gpt-6.2-sol",
  localModel: "",
  effort: "medium",
  offlineFallback: true,
  localContext: 8192,
};

function summary(doc: Record<string, unknown>): DocSummary {
  const content = String(doc.content ?? "");
  return {
    id: String(doc.id),
    title: String(doc.title ?? ""),
    goal: String(doc.goal ?? "").slice(0, 200),
    createdMs: Number(doc.createdMs ?? 0),
    updatedMs: Number(doc.updatedMs ?? 0),
    words: content.split(/\s+/).filter(Boolean).length,
  };
}

export async function browserInvoke<T>(cmd: string, args: Record<string, unknown> | unknown = {}): Promise<T> {
  const a = (args ?? {}) as Record<string, unknown>;
  const docs = read<Record<string, Record<string, unknown>>>("docs", {});
  switch (cmd) {
    case "load_settings":
      return { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>("settings", {}), anthropicApiKey: "", openaiApiKey: "" } as T;
    case "save_settings": {
      // Keys stay where ai_set_key put them, as in the app.
      const keys = read<Partial<Settings>>("settings", {});
      write("settings", { ...(a.settings as Settings), anthropicApiKey: keys.anthropicApiKey ?? "", openaiApiKey: keys.openaiApiKey ?? "" });
      return undefined as T;
    }
    case "ai_status": {
      const st = read<Partial<Settings>>("settings", {});
      return { anthropic: Boolean(st.anthropicApiKey), openai: Boolean(st.openaiApiKey) } as T;
    }
    case "ai_set_key":
    case "ai_delete_key": {
      const st = read<Partial<Settings>>("settings", {});
      const field = a.provider === "openai" ? "openaiApiKey" : "anthropicApiKey";
      write("settings", { ...st, [field]: cmd === "ai_set_key" ? String(a.key ?? "").trim() : "" });
      const next = read<Partial<Settings>>("settings", {});
      return { anthropic: Boolean(next.anthropicApiKey), openai: Boolean(next.openaiApiKey) } satisfies KeyStatus as T;
    }
    case "usage_add":
      write("usage", [...read<unknown[]>("usage", []), a.event]);
      return undefined as T;
    case "usage_list":
      return read("usage", []) as T;
    case "usage_reset":
      write("usage", []);
      return undefined as T;
    case "list_documents":
      return Object.values(docs)
        .map(summary)
        .sort((x, y) => y.updatedMs - x.updatedMs) as T;
    case "load_document": {
      const d = docs[String(a.id)];
      if (!d) throw new Error("That document could not be found");
      return d as T;
    }
    case "save_document": {
      const d = a.doc as Record<string, unknown>;
      docs[String(d.id)] = d;
      write("docs", docs);
      return summary(d) as T;
    }
    case "delete_document":
      delete docs[String(a.id)];
      write("docs", docs);
      return undefined as T;
    case "save_source_text":
      write(`text-${a.id}`, a.pages);
      return undefined as T;
    case "load_source_text":
      return read(`text-${a.id}`, null) as T;
    case "read_source_file": {
      const f = files.get(String(a.id));
      if (!f) throw new Error("This source's PDF is not in this browser session");
      return f.slice(0) as T;
    }
    case "delete_source":
      files.delete(String(a.id));
      return undefined as T;
    case "local_status":
      // The catalog can be browsed in the preview; downloading needs the app.
      return { available: true, installed: [], partial: [] } as T;
    case "ai_cancel":
      stopped = true;
      return undefined as T;
    case "ai_list_models":
      throw new Error("Model lists need the app");
    default:
      if (cmd.startsWith("zotero_")) throw new Error("Zotero needs the Nudge app (it isn't reachable from a plain browser)");
      throw new Error(`“${cmd}” is only available in the app`);
  }
}

/** The PDF's bytes for the stand-in (the app sends them to Rust). */
export function browserSaveFile(id: string, bytes: ArrayBuffer): void {
  files.set(id, bytes);
}

let stopped = false;

const SCRIPT = [
  "[[topic:Audience]] Thanks — that gives me a clear starting point. Before anything else: **who is this for**, and what do you want them to think or do once they've read it?",
  "[[topic:A concrete example]] That's a useful distinction. Can you give me one concrete example from your own experience that shows it? A specific moment works better than a summary.",
  "[[topic:The central claim]] Good — that example is specific. Does it belong in your draft as you wrote it? And what is the claim you want that example to support?",
];

const DISCUSS = [
  "Fair question. What I meant is that a reader finishing the opening knows the setting but not the claim; one sentence saying what you've come to believe would do it.",
  "If that claim comes later on purpose, the opening could at least promise it — what would the reader need to expect to keep going?",
];

/** The line a reviewer opens with: the draft's first and last three words
 *  as it received them (lib/ai/access.ts). With the middle left out, the
 *  scripted reviewer still reports both ends, as a model would. */
function seenLine(draft: string): string {
  const w = draft.replace(/\[… middle of the document omitted …\]/, " ").match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
  return `<<seen first="${w.slice(0, 3).join(" ")}" last="${w.slice(-3).join(" ")}">>`;
}

/** The scripted review, quoting the draft's own opening and closing words
 *  as document references, as the reviewer is asked to. */
function reviewScript(draft: string): string {
  const sentences = draft.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
  const words = (s: string | undefined) => (s ? s.split(/\s+/).slice(0, 7).join(" ").replace(/[.,;:!?]+$/, "") : "");
  const first = words(sentences[0]);
  const last = words(sentences[sentences.length - 1]);
  const at = (w: string) => (w ? ` — [[doc:${w}]]` : "");
  return `The draft names its reader clearly, but the claim it wants that reader to accept isn't stated yet, and nothing yet shows peer review at work in a class.

1. **The opening**${at(first)} says who the piece is for, not what it argues. Consider what you want the reader to believe after reading.
2. **Evidence** — the goal promises a reflection on practice; the draft has no moment from a seminar. A single concrete episode would carry more than a general statement.
3. **What's working**${at(last)} is a clear idea worth keeping as the spine of the piece.
4. **Length** — at this point the draft is far short of what the goal implies; the sections it calls for (method, an example, what you've learned) are still to come.`;
}

export async function browserStream(cmd: string, args: Record<string, unknown>, onEvent: (e: unknown) => void): Promise<void> {
  if (cmd !== "ai_chat") throw new Error(`“${cmd}” is only available in the app`);
  stopped = false;
  const req = args.request as { model: string; system: string; messages: { role: string; content: string }[] };
  const turn = req.messages.filter((m) => m.role === "assistant").length;
  // With a source attached, point at a real sentence of it, as a model would.
  const m = /\[\[page (\d+)\]\]\n([^\n]{20,})/.exec(req.system);
  const quote = m ? m[2].split(/\s+/).slice(0, 9).join(" ") : "";
  const cite = quote ? ` Your first source puts it this way: [[cite:1:${m![1]}:${quote}]] — does that match your experience?` : "";
  const reviewing = req.system.startsWith("You review a draft");
  const discussing = req.system.startsWith("You reviewed");
  // A snapshot's name (lib/snapshots.ts), and opening a folder's files when
  // the writer asks about them (lib/ai/folderContext.ts), as a model would.
  const scripted = (t: string) => browserReply(t, onEvent, req.model);
  if (req.system.startsWith("You name a saved conversation")) return scripted("Earlier goal, before the change");
  const folder = /## Source (\d+)\. Folder:[\s\S]*?\n- ([^·\n]+?) ·/.exec(req.system);
  const lastWords = req.messages[req.messages.length - 1]?.content ?? "";
  if (folder && !req.system.includes("### Open file:") && /\b(folder|files?|notes)\b/i.test(lastWords.split("</document>").pop() ?? "")) {
    return scripted(`[[topic:The folder]] [[load:${folder[1]}:${folder[2].trim()}]]`);
  }
  const draft = /<document>\n([\s\S]*?)\n<\/document>/.exec(req.messages[req.messages.length - 1]?.content ?? "")?.[1] ?? "";
  const text = reviewing
    ? `${seenLine(draft)}\n${reviewScript(draft)}\n\n_(This is a scripted review: the browser preview has no model.)_`
    : discussing
      ? `${DISCUSS[(turn - 1) % DISCUSS.length]}\n\n_(A scripted reply from ${req.model || "the reviewer"}: the browser preview has no model.)_`
      : `${SCRIPT[turn % SCRIPT.length]}${turn === 0 ? cite : ""}\n\n_(This is a scripted reply: the browser preview has no model.)_`;
  return browserReply(text, onEvent, req.model);
}

async function browserReply(text: string, onEvent: (e: unknown) => void, model: string): Promise<void> {
  const send = (e: StreamEvent) => onEvent(e);
  send({ type: "status", message: "Thinking…" });
  await new Promise((r) => setTimeout(r, 300));
  for (const word of text.split(/(?<= )/)) {
    if (stopped) break;
    send({ type: "delta", text: word });
    await new Promise((r) => setTimeout(r, 18));
  }
  send({
    type: "done",
    usage: { inputTokens: 1200, outputTokens: text.length >> 2, cachedInputTokens: 0, cacheWriteTokens: 0 },
    // As the app would: the model asked for, so its cost can be estimated.
    model: model || "preview",
    stop: stopped ? "stopped" : "end_turn",
  });
}
