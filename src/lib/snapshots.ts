// Snapshots of the conversation. A document's goal changes as the writing
// finds its way, and a conversation built on the old goal pulls the guide
// back toward it. So changing the goal offers Save & reset chat: the
// conversation (with its reviews) is put aside under a name and a fresh
// one begins from the new goal. The writer can go back to any snapshot
// from the menu beside the goal (components/chat/Snapshots.tsx); the
// conversation they leave is put aside in its place, so nothing is lost.
//
// The name is the model's, from how the saved goal differs from the other
// one (SNAPSHOT_NAMER in prompts.ts), asked of the service the
// conversation uses. Until it comes back, or if it can't be had, the
// snapshot goes by the start of its goal.
import { applyTo, beginConversation } from "./ai/chat";
import { localOptionsFor } from "./ai/localModels";
import { usageCost } from "./ai/models";
import { SNAPSHOT_NAMER } from "./ai/prompts";
import { sectionsOf } from "./ai/topics";
import { logUsage } from "./ai/usage";
import { newId, updateCurrent } from "./documents";
import { chatChoice, modelOf } from "./settings";
import { toast, useApp } from "./store";
import { invokeStreaming } from "./tauri";
import type { ChatSnapshot, NudgeDoc, StreamEvent, Usage } from "./types";

function fallbackName(goal: string): string {
  const words = goal.replace(/\s+/g, " ").trim().split(" ");
  return words.length > 6 ? `${words.slice(0, 6).join(" ")}…` : words.join(" ") || "Earlier conversation";
}

/** The doc's conversation as a snapshot (named later). */
function snapshotOf(doc: NudgeDoc): ChatSnapshot {
  return {
    id: newId("snap"),
    name: fallbackName(doc.goal),
    naming: true,
    ts: Date.now(),
    goal: doc.goal,
    messages: doc.messages,
    reviews: doc.reviews,
    working: doc.working,
  };
}

function tidy(name: string): string {
  return name
    .replace(/\[\[[^\]]*\]\]/g, "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean)
    ?.replace(/^(name|title)\s*:\s*/i, "")
    .replace(/^["'“”‘’*_]+|["'“”‘’*_.]+$/g, "")
    .trim()
    .slice(0, 60) ?? "";
}

/** Ask the conversation's model for the snapshot's name. */
async function nameSnapshot(doc: NudgeDoc, snap: ChatSnapshot, otherGoal: string): Promise<void> {
  const { settings, keys } = useApp.getState();
  let name = "";
  if (settings) {
    const choice = chatChoice(settings, keys, doc);
    const model = modelOf(settings, choice);
    const topics = sectionsOf(snap.messages).map((s) => s.label).filter(Boolean);
    const ask = [
      `The saved conversation's goal:\n${snap.goal || "(none)"}`,
      `The other goal:\n${otherGoal || "(none)"}`,
      topics.length ? `What the saved conversation covered: ${[...new Set(topics)].slice(0, 8).join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    let text = "";
    let usage: Usage | undefined;
    let servedBy = model;
    try {
      await invokeStreaming<StreamEvent>(
        "ai_chat",
        {
          request: {
            requestId: newId("req"),
            provider: choice.provider,
            model,
            system: SNAPSHOT_NAMER,
            messages: [{ role: "user", content: ask }],
            maxTokens: choice.provider === "local" ? 40 : 2000,
            local: localOptionsFor(choice.provider === "local" ? model : settings.localModel),
          },
        },
        "onEvent",
        (e) => {
          if (e.type === "delta") text += e.text;
          else if (e.type === "done") {
            usage = e.usage;
            if (e.model) servedBy = e.model;
          }
        },
      );
      name = tidy(text);
      const cost = choice.provider === "local" ? 0 : usageCost(servedBy, usage);
      if (usage) logUsage("chat", choice.provider, servedBy, usage, cost);
      if (cost) await applyTo(doc.id, (d) => ({ ...d, costUsd: d.costUsd + cost }));
    } catch {
      // keeps the name from its goal
    }
  }
  await applyTo(doc.id, (d) => ({
    ...d,
    snapshots: (d.snapshots ?? []).map((s) => (s.id === snap.id ? { ...s, name: s.naming && name ? name : s.name, naming: false } : s)),
  }));
}

/** Change the goal, put the conversation aside, and begin a new one. */
export async function saveAndReset(goal: string): Promise<void> {
  const app = useApp.getState();
  const doc = app.current;
  const g = goal.trim();
  if (!doc || !g || app.streaming) return;
  const snap = doc.messages.length ? snapshotOf(doc) : null;
  updateCurrent((d) => ({ ...d, snapshots: snap ? [snap, ...(d.snapshots ?? [])] : d.snapshots, messages: [], reviews: [], working: null }));
  app.setRepliesHidden(false);
  if (snap) void nameSnapshot(doc, snap, g);
  await beginConversation(g);
}

/** Go back to a snapshot; the conversation now open is put aside. */
export function restoreSnapshot(id: string): void {
  const app = useApp.getState();
  const doc = app.current;
  const target = doc?.snapshots?.find((s) => s.id === id);
  if (!doc || !target) return;
  if (app.streaming) {
    toast("Wait for the reply to finish first");
    return;
  }
  const leaving = doc.messages.length ? snapshotOf(doc) : null;
  updateCurrent((d) => ({
    ...d,
    goal: target.goal,
    messages: target.messages,
    reviews: target.reviews,
    working: target.working,
    snapshots: [...(leaving ? [leaving] : []), ...(d.snapshots ?? []).filter((s) => s.id !== id)],
  }));
  app.setRepliesHidden(false);
  if (leaving) void nameSnapshot(doc, leaving, target.goal);
}

export function renameSnapshot(id: string, name: string): void {
  const n = name.trim();
  if (!n) return;
  updateCurrent((d) => ({ ...d, snapshots: (d.snapshots ?? []).map((s) => (s.id === id ? { ...s, name: n, naming: false } : s)) }));
}

export function deleteSnapshot(id: string): void {
  updateCurrent((d) => ({ ...d, snapshots: (d.snapshots ?? []).filter((s) => s.id !== id) }));
}
