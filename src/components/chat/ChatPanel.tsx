// The conversation column. A new document opens on its goal screen: what
// the document is for, and the PDFs that bear on it. Once begun, the goal
// stays at the head (it can be edited), with the review bar attached under
// it once the document has been reviewed (ReviewBar.tsx), the earlier
// conversations beside it (Snapshots.tsx), and the sources
// under that (they fold to a line); the conversation runs below, with its history marks down the
// left (HistoryMarks.tsx), and the composer (the document's own editor,
// full width) is at the foot, over what the
// document has cost with each service and the switch between the online
// services and the on-device model. The column itself folds away to a
// rail (App.tsx).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { beginConversation, retryLast, sendMessage, stopReply } from "../../lib/ai/chat";
import { localLabel } from "../../lib/ai/localModels";
import { formatUsd, modelLabel } from "../../lib/ai/models";
import { sectionsOf } from "../../lib/ai/topics";
import { documentCosts } from "../../lib/ai/usage";
import { updateCurrent } from "../../lib/documents";
import { chatChoice, choiceFor, modelOf, onlineChoice, providerLabel, readyFor } from "../../lib/settings";
import { saveAndReset } from "../../lib/snapshots";
import { toast, useApp, usePrefs } from "../../lib/store";
import type { NudgeDoc, Source } from "../../lib/types";
import { ChevronIcon, RetryIcon, SendIcon, SidebarIcon, Spinner, StopIcon } from "../Icons";
import { caretClasses, caretColor } from "../../editor/caret";
import { createComposer, type EditorHandles } from "../../editor/editor";
import { Resizer } from "../Resizer";
import { HistoryMarks, holdPlace, type Mark } from "./HistoryMarks";
import { MessageBubble, StreamingBubble } from "./MessageBubble";
import { ReviewBar } from "./ReviewBar";
import { SnapshotMenu } from "./Snapshots";
import { AttachMenu, DropZone, SourceChip } from "./Sources";

function GoalSetup({ doc }: { doc: NudgeDoc }) {
  const [goal, setGoal] = useState(doc.goal);
  const settings = useApp((s) => s.settings);
  const keys = useApp((s) => s.keys);
  const ready = readyFor(settings, keys, "chat");
  const openSettings = useApp((s) => s.openSettings);
  const reading = doc.sources.some((s) => s.status === "reading");
  const begin = () => void beginConversation(goal);
  return (
    <div className="goal-setup">
      <label className="name-field">
        <span>Name</span>
        <input
          value={doc.title === "Untitled" && !doc.titled ? "" : doc.title}
          placeholder="Untitled"
          onChange={(e) => updateCurrent((d) => ({ ...d, title: e.target.value || "Untitled", titled: Boolean(e.target.value.trim()) }))}
        />
      </label>
      <h1>What is this document for?</h1>
      <p className="goal-hint">
        Say what you want to write and who it's for. Nudge will ask the questions; the answers — and every word of the
        document — are yours.
      </p>
      <textarea
        className="goal-input"
        autoFocus
        rows={4}
        value={goal}
        placeholder="e.g. A 1,500-word reflection for my teaching portfolio on how I use peer review in first-year seminars."
        onChange={(e) => setGoal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) begin();
        }}
      />
      <h2>Supporting sources</h2>
      <DropZone />
      {doc.sources.length > 0 && (
        <div className="source-strip setup">
          {doc.sources.map((s, i) => (
            <SourceChip key={s.id} source={s} n={i + 1} />
          ))}
        </div>
      )}
      <div className="goal-actions">
        {!ready.ok && (
          <span className="goal-warn">
            {ready.why} —{" "}
            <button className="link" onClick={() => openSettings(settings && choiceFor(settings, "chat").provider === "local" ? "offline" : "ai")}>
              open Settings
            </button>
          </span>
        )}
        <button className="btn primary" disabled={!goal.trim() || !ready.ok || reading} onClick={begin}>
          {reading ? "Reading sources…" : "Begin"}
        </button>
      </div>
    </div>
  );
}

/** The goal at the head of the conversation. Edited, its default is Save
 *  & reset chat: the conversation so far is put aside under a name
 *  (Snapshots.tsx) and a new one begins from the new goal. Save goal only
 *  keeps the conversation going under the new goal. */
function GoalCard({ doc }: { doc: NudgeDoc }) {
  const [editing, setEditing] = useState(false);
  const [goal, setGoal] = useState(doc.goal);
  const busy = useApp((s) => Boolean(s.streaming));
  const reset = () => {
    if (!goal.trim() || busy) return;
    setEditing(false);
    void saveAndReset(goal);
  };
  if (editing) {
    return (
      <div className="goal-card editing">
        <textarea
          autoFocus
          rows={3}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) reset();
          }}
        />
        <div className="goal-card-actions">
          <button className="btn" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button
            className="btn"
            title="Keep this conversation, under the new goal"
            onClick={() => {
              updateCurrent((d) => ({ ...d, goal: goal.trim() || d.goal }));
              setEditing(false);
            }}
          >
            Save goal only
          </button>
          <button
            className="btn primary"
            disabled={!goal.trim() || busy}
            title="Put this conversation aside, named for how the goal changed, and begin a new one (⌘↩)"
            onClick={reset}
          >
            Save &amp; reset chat
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="goal-row">
      <button className="goal-card" title="Edit the goal" onClick={() => { setGoal(doc.goal); setEditing(true); }}>
        <span className="goal-label">Goal</span>
        <span className="goal-text">{doc.goal}</span>
      </button>
      <SnapshotMenu snapshots={doc.snapshots ?? []} />
    </div>
  );
}

/** Shortest the composer's writing area can be dragged, in px. */
const MIN_COMPOSER = 60;

/** The composer: the document's own editor (editor.ts `createComposer`),
 *  full width and unboxed, in the conversation's margins, so an answer is
 *  written as the document is. ↩ sends, ⇧↩ starts a new line. Its top edge
 *  is dragged like the columns' edges to make it taller or shorter (the
 *  height is kept with the other preferences). Under it, the attach menu
 *  and Send / Stop. */
function Composer({ busy }: { busy: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandles | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [empty, setEmpty] = useState(true);
  const prefs = usePrefs();

  useEffect(() => {
    if (!host.current) return;
    const p = usePrefs.getState();
    const ed = createComposer(
      host.current,
      (text) => setEmpty(!text.trim()),
      (text) => {
        const t = text.trim();
        if (!t || busyRef.current) return false;
        void sendMessage(t);
        return true;
      },
      { shortcuts: p.shortcuts, focus: p.focusMode, spellcheck: p.spellcheck, hint: "Your answer, in full sentences…" },
    );
    editor.current = ed;
    return () => {
      ed.view.destroy();
      editor.current = null;
    };
  }, []);
  useEffect(() => editor.current?.setShortcuts(prefs.shortcuts), [prefs.shortcuts]);
  useEffect(() => editor.current?.setModes(prefs.focusMode, false), [prefs.focusMode]);
  useEffect(() => editor.current?.setSpellcheck(prefs.spellcheck), [prefs.spellcheck]);

  const send = () => {
    const v = editor.current?.view;
    const t = v?.state.doc.toString().trim();
    if (!v || !t || busy) return;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: "" } });
    void sendMessage(t);
    v.focus();
  };
  // Dragging the top edge up makes the writing area taller.
  const resize = (dy: number) => {
    const max = Math.max(MIN_COMPOSER, Math.floor(window.innerHeight * 0.7));
    const h = usePrefs.getState().composerHeight - dy;
    prefs.set("composerHeight", Math.min(max, Math.max(MIN_COMPOSER, h)));
  };
  return (
    <div
      className="composer"
      style={
        {
          "--doc-font": `"${prefs.editorFont}", "iA Writer Quattro", Georgia, serif`,
          "--doc-line-height": prefs.lineHeight,
        } as React.CSSProperties
      }
    >
      <Resizer axis="y" onDrag={resize} />
      <div
        className={`doc-editor composer-editor ${caretClasses(prefs.caretShape, prefs.caretAnimation)}${prefs.focusMode ? " focus" : ""}`}
        style={{ "--caret": caretColor(prefs.caretColor), height: prefs.composerHeight } as React.CSSProperties}
        ref={host}
        onMouseDown={(e) => {
          // A press in the empty space under the text puts the caret at its end.
          const v = editor.current?.view;
          if (v && e.target === e.currentTarget) {
            e.preventDefault();
            v.dispatch({ selection: { anchor: v.state.doc.length } });
            v.focus();
          }
        }}
      />
      <div className="composer-tools">
        <AttachMenu />
        <span className="composer-gap" />
        {busy ? (
          <button className="send-btn stop" title="Stop" onClick={stopReply}>
            <StopIcon />
          </button>
        ) : (
          <button className="send-btn" title="Send (↩)" disabled={empty} onClick={send}>
            <SendIcon />
          </button>
        )}
      </div>
    </div>
  );
}

/** Under the composer: what this document has cost with each service used
 *  for it (its conversation and its reviews), with the detail by model on
 *  hover, and to its right Use Local, which moves the conversation to the
 *  on-device model. There the costs give way to the model answering and
 *  Use APIs, which moves it back. The move is this document's own (NudgeDoc.chatService); the
 *  sources go with it, as the on-device model reads them (context.ts). */
function CostFoot({ doc }: { doc: NudgeDoc }) {
  const settings = useApp((s) => s.settings);
  const keys = useApp((s) => s.keys);
  const openSettings = useApp((s) => s.openSettings);
  if (!settings) return <div className="chat-foot" />;
  const choice = chatChoice(settings, keys, doc);
  const chat = choice.provider;
  const online = onlineChoice(settings, keys);
  const move = (to: "local" | "online") => {
    if (to === "local" && !settings.localModel) {
      toast("Download an on-device model first");
      openSettings("offline");
    } else if (to === "online" && !online) {
      toast("Add an API key first");
      openSettings("ai");
    } else updateCurrent((d) => ({ ...d, chatService: to }));
  };
  if (chat === "local") {
    return (
      <div className="chat-foot">
        <span title="The on-device model answering this conversation">On-device: {localLabel(modelOf(settings, choice))}</span>
        <button
          className="foot-switch"
          title={online ? `Continue this conversation with ${modelLabel(modelOf(settings, online))}` : "Add an API key in Settings → AI"}
          onClick={() => move("online")}
        >
          Use APIs
        </button>
      </div>
    );
  }
  const costs = documentCosts(doc);
  const use = { chat: "chat", review: "review" } as const;
  return (
    <div className="chat-foot">
      {!costs.some((c) => c.provider === chat) && <span>{providerLabel(chat)}</span>}
      {costs.map((c) => (
        <span
          key={c.provider}
          className="cost"
          title={c.parts.map((p) => `${p.model ? modelLabel(p.model) : "Unknown model"} (${use[p.use]}): ${formatUsd(p.costUsd)}`).join("\n")}
        >
          {providerLabel(c.provider)} {formatUsd(c.costUsd)}
        </span>
      ))}
      <button
        className="foot-switch"
        title={settings.localModel ? `Continue this conversation with ${localLabel(settings.localModel)}, on this device` : "Download an on-device model in Settings → Offline model"}
        onClick={() => move("local")}
      >
        Use Local
      </button>
    </div>
  );
}

/** Words selected inside one of the writer's messages, and which message:
 *  its Add button then adds just those ("Add selection to document"). */
function useMessageSelection(): { id: string; text: string } | null {
  const [sel, setSel] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    const textOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>(".msg-user .msg-text") ?? null;
    const onChange = () => {
      const s = window.getSelection();
      let next: { id: string; text: string } | null = null;
      if (s && !s.isCollapsed) {
        const at = textOf(s.anchorNode);
        const id = at?.closest<HTMLElement>("[data-msg]")?.dataset.msg;
        const text = s.toString().trim();
        // Within one message only.
        if (at && at === textOf(s.focusNode) && id && text) next = { id, text };
      }
      setSel((prev) => (prev?.id === next?.id && prev?.text === next?.text ? prev : next));
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);
  return sel;
}

/** The sources under the review bar: their chips, folding to a single
 *  line that names how many there are. */
function SourceList({ sources }: { sources: Source[] }) {
  const open = usePrefs((s) => s.sourcesOpen);
  const set = usePrefs((s) => s.set);
  if (sources.length === 0) return null;
  const reading = sources.some((s) => s.status === "reading");
  return (
    <div className={`sources${open ? " open" : ""}`}>
      <button className="sources-toggle" aria-expanded={open} title={open ? "Fold the sources" : "Show the sources"} onClick={() => set("sourcesOpen", !open)}>
        <span className={`chev${open ? " open" : ""}`}>
          <ChevronIcon size={13} />
        </span>
        <span className="sources-label">Sources</span>
        <span className="sources-count">{sources.length}</span>
        {!open && reading && <Spinner size={11} />}
      </button>
      {open && (
        <div className="source-strip">
          {sources.map((s, i) => (
            <SourceChip key={s.id} source={s} n={i + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatPanel() {
  const doc = useApp((s) => s.current);
  const messages = useApp((s) => s.current?.messages);
  const sources = useApp((s) => s.current?.sources);
  const streaming = useApp((s) => (s.streaming && s.streaming.docId === s.current?.id ? s.streaming : null));
  const anyStreaming = useApp((s) => Boolean(s.streaming));
  const insert = useApp((s) => s.insertIntoDocument);
  const fontSize = usePrefs((s) => s.chatFontSize);
  const setPref = usePrefs((s) => s.set);
  const selected = useMessageSelection();
  const hidden = useApp((s) => s.repliesHidden);
  const setHidden = useApp((s) => s.setRepliesHidden);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // Back to the writer's message that was in view, once the replies are hidden or shown.
  const restorePlace = useRef<(() => void) | null>(null);

  // Follow the conversation as it grows, unless the writer has scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages?.length, streaming?.text, streaming?.status]);

  const sections = useMemo(() => (messages ? sectionsOf(messages) : []), [messages]);
  // With the replies hidden, a mark goes to the section's first message of the writer's.
  const marks = useMemo<Mark[]>(
    () => sections.flatMap((s) => (hidden ? (s.firstUser ? [{ key: s.first, label: s.label, anchor: s.firstUser }] : []) : [{ key: s.first, label: s.label, anchor: s.first }])),
    [sections, hidden],
  );

  const toggleReplies = () => {
    const el = scroller.current;
    restorePlace.current = el ? holdPlace(el, ".msg-user[data-msg]") : null;
    setHidden(!hidden);
  };

  // The writer's message that was in view stays where it was. Shown again
  // by a new message, the conversation goes to its end.
  useLayoutEffect(() => {
    const el = scroller.current;
    const restore = restorePlace.current;
    restorePlace.current = null;
    if (!el) return;
    if (restore) restore();
    else {
      el.scrollTop = el.scrollHeight;
      stick.current = true;
    }
  }, [hidden]);

  const style = { "--chat-font-size": `${fontSize}px` } as React.CSSProperties;
  if (!doc || !messages || !sources) return <section className="chat" style={style} />;
  const begun = messages.length > 0;
  if (!begun) {
    return (
      <section className="chat" style={style}>
        <GoalSetup doc={doc} />
      </section>
    );
  }
  const last = messages[messages.length - 1];
  const awaiting = last.role === "user" && !streaming;
  return (
    <section className="chat" style={style}>
      <header className="chat-head">
        <div className="chat-head-top">
          <GoalCard doc={doc} />
          <button className="icon-btn chat-fold" title="Hide the conversation (⌘⇧K)" onClick={() => setPref("chatOpen", false)}>
            <SidebarIcon size={16} />
          </button>
        </div>
        <ReviewBar key={doc.id} doc={doc} sources={sources} />
        <SourceList sources={sources} />
      </header>
      <div className="chat-body">
        <HistoryMarks marks={marks} scroller={scroller} hidden={hidden} onToggle={toggleReplies} />
        <div
          className="chat-scroll"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          }}
        >
          {messages.map((m) =>
            m.kind === "kickoff" || (hidden && m.role === "assistant") ? null : (
              <MessageBubble key={m.id} message={m} sources={sources} onInsert={insert} selection={selected?.id === m.id ? selected.text : undefined} />
            ),
          )}
          {streaming?.kind === "reply" && !hidden && <StreamingBubble text={streaming.text} status={streaming.status} sources={sources} />}
          {awaiting && (
            <div className="msg-retry">
              No reply yet.{" "}
              <button className="link" disabled={anyStreaming} onClick={() => void retryLast()}>
                <RetryIcon size={12} /> Ask again
              </button>
            </div>
          )}
        </div>
      </div>
      <Composer busy={Boolean(streaming)} />
      <CostFoot doc={doc} />
    </section>
  );
}
