// Talking with the reviewer about one point of its review, in the review
// bar under that point (components/chat/ReviewThread.tsx). The reply comes
// from the reviewer's side, not the guide's: by default the model that
// wrote the review (else the Review use's), and the writer can switch
// model between messages. Each point's conversation is kept with its
// review (Review.threads), and what it costs counts as Review.
import { newId, updateCurrent } from "../documents";
import { choiceFor, modelOf } from "../settings";
import { useApp } from "../store";
import type { ChatMessage, NudgeDoc, Provider, Review, UseChoice } from "../types";
import { buildPointChat } from "./context";
import { applyTo, exchange, finished, LOCAL_REVIEW_TOKENS, withFallback } from "./chat";

export function threadOf(review: Review, item: number): ChatMessage[] {
  return review.threads?.[String(item)] ?? [];
}

function withThread(d: NudgeDoc, reviewId: string, item: number, fn: (t: ChatMessage[]) => ChatMessage[], cost = 0): NudgeDoc {
  return {
    ...d,
    costUsd: d.costUsd + cost,
    reviews: d.reviews.map((r) => (r.id !== reviewId ? r : { ...r, threads: { ...r.threads, [String(item)]: fn(threadOf(r, item)) } })),
  };
}

/** The model a point's conversation starts with: the one the latest reply
 *  in it came from, else the review's own, else the Review use's. */
export function defaultChoice(review: Review, item: number, available: Provider[]): UseChoice | null {
  const settings = useApp.getState().settings;
  const last = [...threadOf(review, item)].reverse().find((m) => m.role === "assistant" && m.provider);
  if (last?.provider && available.includes(last.provider)) return { provider: last.provider, model: last.model ?? "" };
  if (review.provider && available.includes(review.provider)) return { provider: review.provider, model: review.model ?? "" };
  if (!settings) return null;
  const c = choiceFor(settings, "review");
  return { provider: c.provider, model: modelOf(settings, c) };
}

async function reply(reviewId: string, item: number, choice: UseChoice): Promise<void> {
  const settings = useApp.getState().settings;
  if (!settings) return;
  await withFallback(choice.provider, modelOf(settings, choice), async (provider, model) => {
    const doc = useApp.getState().current;
    const review = doc?.reviews.find((r) => r.id === reviewId);
    if (!doc || !review) return;
    const local = provider === "local" ? { nCtx: settings.localContext, replyTokens: LOCAL_REVIEW_TOKENS } : null;
    const got = await exchange(
      doc,
      () => buildPointChat(doc, review, item, local),
      provider,
      model,
      "review",
      { kind: "thread", thread: { reviewId, item }, status: "" },
      LOCAL_REVIEW_TOKENS,
    );
    const content = finished(got.text, got.stop);
    if (content === null) return;
    const msg: ChatMessage = {
      id: newId("msg"),
      role: "assistant",
      content,
      ts: Date.now(),
      provider,
      model: got.servedBy,
      usage: got.usage,
      costUsd: got.costUsd,
    };
    await applyTo(doc.id, (d) => withThread(d, reviewId, item, (t) => [...t, msg], got.costUsd));
  });
}

export async function sendPointMessage(reviewId: string, item: number, text: string, choice: UseChoice): Promise<void> {
  const t = text.trim();
  if (!t || useApp.getState().streaming) return;
  const msg: ChatMessage = { id: newId("msg"), role: "user", content: t, ts: Date.now() };
  updateCurrent((d) => withThread(d, reviewId, item, (th) => [...th, msg]));
  await reply(reviewId, item, choice);
}

/** Ask again, after an error or a stop, or to hear it from another model:
 *  a last reply of the reviewer's is set aside first. */
export async function retryPoint(reviewId: string, item: number, choice: UseChoice): Promise<void> {
  if (useApp.getState().streaming) return;
  updateCurrent((d) => withThread(d, reviewId, item, (t) => (t[t.length - 1]?.role === "assistant" ? t.slice(0, -1) : t)));
  await reply(reviewId, item, choice);
}
