// Running the conversation: beginning it from the goal, sending the
// writer's messages, streaming the guide's replies into the store, and
// stopping one midway — and the document's Review, which streams a
// reviewer's assessment into the review bar under the goal the same way.
// Each takes the service and model its use is set to (Settings → AI →
// Uses). When an online service can't be reached and an on-device model is
// installed, the request is answered on the device instead (Settings → AI,
// "Without a network"). A reply that only asks to open files of a folder
// source is not kept: the files are opened and the guide asked again with
// them (folderContext.ts). Talking with the reviewer about one of its
// points (reviewThread.ts) goes through the same streaming here.
import { newId, updateCurrent } from "../documents";
import { chatChoice, choiceFor, modelOf } from "../settings";
import { invoke, invokeStreaming } from "../tauri";
import { toast, useApp, type Streaming } from "../store";
import type { ChatMessage, NudgeDoc, Provider, Review, Settings, StreamEvent, Usage, UseId } from "../types";
import { withVersion } from "../versions";
import { checkAccess, takeSeen } from "./access";
import { buildLocal, buildOnline, buildReview, type Built } from "./context";
import { parseLoads, resolveLoads, stripLoads, withOpened } from "./folderContext";
import { localOptionsFor } from "./localModels";
import { usageCost } from "./models";
import { kickoffMessage } from "./prompts";
import { stripTopic } from "./topics";
import { logUsage } from "./usage";

const LOCAL_REPLY_TOKENS = 700;
export const LOCAL_REVIEW_TOKENS = 1100;

export async function beginConversation(goal: string): Promise<void> {
  const g = goal.trim();
  if (!g) return;
  const doc = useApp.getState().current;
  if (!doc) return;
  const kickoff: ChatMessage = {
    id: newId("msg"),
    role: "user",
    kind: "kickoff",
    content: kickoffMessage(g, doc.sources.length),
    ts: Date.now(),
  };
  // The goal is not the document's name: that stays as the writer set it.
  updateCurrent((d) => ({ ...d, goal: g, messages: [kickoff] }));
  await run("chat");
}

export async function sendMessage(text: string): Promise<void> {
  const t = text.trim();
  if (!t || useApp.getState().streaming) return;
  const msg: ChatMessage = { id: newId("msg"), role: "user", content: t, ts: Date.now() };
  // Answering brings back the guide's replies, if the writer had hidden them.
  useApp.getState().setRepliesHidden(false);
  updateCurrent((d) => ({ ...d, messages: [...d.messages, msg] }));
  await run("chat");
}

/** Ask again for the last reply (after an error, or to hear it otherwise). */
export async function retryLast(): Promise<void> {
  const doc = useApp.getState().current;
  if (!doc || useApp.getState().streaming) return;
  const last = doc.messages[doc.messages.length - 1];
  useApp.getState().setRepliesHidden(false);
  if (last?.role === "assistant") updateCurrent((d) => ({ ...d, messages: d.messages.slice(0, -1) }));
  await run("chat");
}

/** Review the document against the goal; the review goes into the bar
 *  under the goal, where the writer decides what to take up. */
export async function reviewDocument(): Promise<void> {
  const doc = useApp.getState().current;
  if (!doc || useApp.getState().streaming) return;
  if (!doc.content.trim()) {
    toast("There's nothing in the document to review yet");
    return;
  }
  // The text the reviewer reads, kept for Compare and for talking about
  // the review afterwards.
  updateCurrent((d) => withVersion(d, "reviewed"), { touch: false });
  await run("review");
}

export function stopReply(): void {
  const s = useApp.getState().streaming;
  if (s) void invoke("ai_cancel", { id: s.requestId });
}

function offline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Run `go` with the service and model asked for, or on the device when
 *  the network is gone (before, or as the request fails) and fallback is
 *  on. Errors end up as toasts. */
export async function withFallback(provider: Provider, model: string, go: (p: Provider, m: string) => Promise<void>): Promise<void> {
  const settings = useApp.getState().settings;
  if (!settings) return;
  const canFallBack = settings.offlineFallback && Boolean(settings.localModel);
  if (provider !== "local" && offline() && canFallBack) {
    provider = "local";
    model = settings.localModel;
    toast("No network — the on-device model is answering");
  }
  try {
    await go(provider, model);
  } catch (e) {
    const msg = String(e).replace(/^Error:\s*/, "");
    if (provider !== "local" && msg.includes("OFFLINE:") && canFallBack) {
      toast("Couldn't reach the online model — the on-device model is answering");
      try {
        await go("local", settings.localModel);
        return;
      } catch (e2) {
        toast(String(e2).replace(/^Error:\s*/, ""), "error");
        return;
      }
    }
    toast(msg.replace("OFFLINE: ", ""), "error");
  }
}

async function run(use: UseId): Promise<void> {
  const app = useApp.getState();
  const settings = app.settings;
  const doc = app.current;
  if (!settings || !doc || app.streaming) return;
  const choice = use === "chat" ? chatChoice(settings, app.keys, doc) : choiceFor(settings, use);
  await withFallback(choice.provider, modelOf(settings, choice), (provider, model) =>
    stream(useApp.getState().current ?? doc, settings, use, provider, model),
  );
}

async function build(doc: NudgeDoc, settings: Settings, use: UseId, provider: Provider): Promise<Built> {
  const local = provider === "local";
  if (use === "review") {
    return buildReview(doc, local ? { nCtx: settings.localContext, replyTokens: LOCAL_REVIEW_TOKENS } : null, reviewsWithSources(doc));
  }
  return local ? buildLocal(doc, settings.localContext, LOCAL_REPLY_TOKENS) : buildOnline(doc);
}

/** Whether a review of `doc` now is given its sources: the Review
 *  button's menu says, and there have to be some. */
export function reviewsWithSources(doc: NudgeDoc): boolean {
  return doc.reviewSources !== false && doc.sources.length > 0;
}

/** What the writer sees of a reply as it streams: [[load:…]] markers
 *  (and the start of one) left out. */
function shown(text: string): string {
  return stripLoads(text).replace(/\[\[(l(o(a(d(:[^\]]*)?)?)?)?)?$/, "");
}

/** Change a document, whether it is the open one or not; returns it as changed. */
export async function applyTo(docId: string, fn: (d: NudgeDoc) => NudgeDoc): Promise<NudgeDoc | null> {
  if (useApp.getState().current?.id === docId) {
    updateCurrent(fn);
    return useApp.getState().current;
  }
  try {
    const saved = await invoke<NudgeDoc>("load_document", { id: docId });
    const next = { ...fn(saved), updatedMs: Date.now() };
    await invoke("save_document", { doc: next });
    return next;
  } catch {
    // the document was deleted meanwhile
    return null;
  }
}

export interface Exchanged {
  /** The reply as it came, untrimmed. */
  text: string;
  stop: string;
  usage?: Usage;
  servedBy: string;
  costUsd: number;
  built: Built;
}

/** Build the request, send it and stream the reply into the store as
 *  `target` says; log what it cost. A guide's reply streams without its
 *  [[load:…]] markers. */
export async function exchange(
  doc: NudgeDoc,
  makeRequest: () => Promise<Built>,
  provider: Provider,
  model: string,
  use: UseId,
  target: Pick<Streaming, "kind" | "thread" | "status">,
  localTokens: number,
): Promise<Exchanged> {
  const settings = useApp.getState().settings;
  const requestId = newId("req");
  useApp.getState().setStreaming({ docId: doc.id, requestId, text: "", ...target });

  let text = "";
  let usage: Usage | undefined;
  let servedBy = model;
  let stop = "";
  let built: Built;
  try {
    built = await makeRequest();
    await invokeStreaming<StreamEvent>(
      "ai_chat",
      {
        request: {
          requestId,
          provider,
          model,
          system: built.system,
          messages: built.messages,
          // Online models think before they answer, inside this budget.
          maxTokens: provider === "local" ? localTokens : 16000,
          local: localOptionsFor(provider === "local" ? model : (settings?.localModel ?? "")),
        },
      },
      "onEvent",
      (e) => {
        const s = useApp.getState().streaming;
        if (!s || s.requestId !== requestId) return;
        if (e.type === "status") useApp.getState().setStreaming({ ...s, status: e.message });
        else if (e.type === "delta") {
          text += e.text;
          if (target.kind === "reply") {
            const visible = shown(text);
            const status = stripTopic(visible).trim() ? "" : /\[\[l/.test(text) ? "Looking through the folder…" : s.status;
            useApp.getState().setStreaming({ ...s, text: visible, status });
          } else useApp.getState().setStreaming({ ...s, text, status: "" });
        } else if (e.type === "done") {
          usage = e.usage;
          if (e.model) servedBy = e.model;
          stop = e.stop;
        }
      },
    );
  } finally {
    useApp.getState().setStreaming(null);
  }

  const costUsd = provider === "local" ? 0 : usageCost(servedBy, usage);
  if (usage) logUsage(use, provider, servedBy, usage, costUsd);
  return { text, stop, usage, servedBy, costUsd, built };
}

/** A reply as it is kept: trimmed, with " …" if it was stopped. Null when
 *  it was stopped before a word arrived. */
export function finished(text: string, stop: string): string | null {
  if (!text.trim()) {
    if (stop === "stopped") return null;
    throw new Error("The model returned an empty reply");
  }
  return stop === "stopped" ? `${text.trim()} …` : text.trim();
}

/** Rounds of opening folder files before a reply must stand. */
const MAX_LOAD_ROUNDS = 2;

async function stream(doc: NudgeDoc, settings: Settings, use: UseId, provider: Provider, model: string, round = 0): Promise<void> {
  const reviewing = use === "review";
  const got = await exchange(
    doc,
    () => build(doc, settings, use, provider),
    provider,
    model,
    use,
    { kind: reviewing ? "review" : "reply", status: reviewing ? "Reviewing the document…" : round > 0 ? "Reading the files…" : "" },
    reviewing ? LOCAL_REVIEW_TOKENS : LOCAL_REPLY_TOKENS,
  );
  const { stop, servedBy, usage, costUsd } = got;
  let text = got.text;

  // The guide asked to open files of a folder: open them, and ask again.
  const loads = use === "chat" && stop !== "stopped" ? parseLoads(text) : [];
  if (loads.length) {
    const opened = round < MAX_LOAD_ROUNDS ? await resolveLoads(doc, loads) : [];
    if (opened.length) {
      const next = await applyTo(doc.id, (d) => ({ ...withOpened(d, opened), costUsd: d.costUsd + costUsd }));
      if (!next) return;
      const names = opened.map((o) => o.path.split("/").pop()).join(", ");
      toast(`Opened ${opened.length === 1 ? names : `${opened.length} files: ${names}`}`);
      await stream(next, settings, use, provider, model, round + 1);
      return;
    }
    text = stripLoads(text);
    if (!text.trim() && stop !== "stopped") text = "I couldn't find the files I was looking for in the folder. Which ones did you mean?";
  }

  if (use === "chat") text = stripLoads(text);
  const content = finished(text, stop);
  if (content === null) return;
  const ts = Date.now();
  // A new review takes over from the last: a point of the old one that was
  // being worked on is put down. Its first line, the words it says it saw,
  // is taken out and checked (lib/ai/access.ts).
  const add: (d: NudgeDoc) => NudgeDoc = reviewing
    ? (d) => {
        const seen = takeSeen(content);
        const review: Review = {
          id: newId("rev"),
          ts,
          content: seen.content,
          provider,
          model: servedBy,
          usage,
          costUsd,
          done: [],
          // Noted only when there were sources to leave out.
          ...(doc.sources.length ? { withSources: reviewsWithSources(doc) } : {}),
          ...(got.built.sent ? { access: checkAccess(got.built.sent, seen) } : {}),
          versionId: [...(d.versions ?? [])].reverse().find((v) => v.content === doc.content)?.id,
        };
        return { ...d, reviews: [...(d.reviews ?? []), review], working: null, costUsd: d.costUsd + costUsd };
      }
    : (d) => {
        const reply: ChatMessage = { id: newId("msg"), role: "assistant", content, ts, provider, model: servedBy, usage, costUsd };
        return { ...d, messages: [...d.messages, reply], costUsd: d.costUsd + costUsd };
      };
  // The reply belongs to the document it was asked in, even if another
  // is open by the time it arrives.
  await applyTo(doc.id, add);
}
