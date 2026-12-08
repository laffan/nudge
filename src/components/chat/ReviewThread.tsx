// A conversation with the reviewer about one point of its review, opened
// under the point in the review bar (Discuss), or under the point being
// worked on. The replies come from the reviewer's model, not the guide's
// (lib/ai/reviewThread.ts); the menu beside the composer changes the model
// for the next message, so a point can be put to another model midway.
// The writer's messages here are a conversation about the advice, not
// material for the document, so they aren't dragged across as the
// conversation's are.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { choiceLabel, installedLocal, modelsFor, servicesFor } from "../../lib/ai/choices";
import { defaultChoice, retryPoint, sendPointMessage, threadOf } from "../../lib/ai/reviewThread";
import { providerLabel } from "../../lib/settings";
import { useApp } from "../../lib/store";
import type { Provider, Review, Source, UseChoice } from "../../lib/types";
import { CopyIcon, RetryIcon, SendIcon, StopIcon } from "../Icons";
import { copyText, plain, ReplyMarkdown, Thinking } from "./MessageBubble";
import { stopReply } from "../../lib/ai/chat";

const key = (c: UseChoice) => `${c.provider}\u0000${c.model}`;

/** The service and model for the next message, from those set up. */
function ModelMenu({ value, onChange, installed }: { value: UseChoice | null; onChange: (c: UseChoice) => void; installed: string[] }) {
  const keys = useApp((s) => s.keys);
  const services = servicesFor(keys, installed);
  if (!value) return null;
  const known = services.some((p) => modelsFor(p, installed).some((m) => m.id === value.model && p === value.provider));
  return (
    <select
      className="thread-model"
      aria-label="Model for the next message"
      title="The model that answers your next message"
      value={key(value)}
      onChange={(e) => {
        const [provider, model] = e.target.value.split("\u0000");
        onChange({ provider: provider as Provider, model });
      }}
    >
      {!known && <option value={key(value)}>{choiceLabel(value.provider, value.model) || providerLabel(value.provider)}</option>}
      {services.map((p) => (
        <optgroup key={p} label={providerLabel(p)}>
          {modelsFor(p, installed).map((m) => (
            <option key={m.id} value={key({ provider: p, model: m.id })}>
              {m.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function ReviewThread({ review, item, sources, readOnly = false }: { review: Review; item: number; sources: Source[]; readOnly?: boolean }) {
  const thread = threadOf(review, item);
  const streaming = useApp((s) =>
    s.streaming?.kind === "thread" && s.streaming.thread?.reviewId === review.id && s.streaming.thread.item === item ? s.streaming : null,
  );
  const busy = useApp((s) => Boolean(s.streaming));
  const keys = useApp((s) => s.keys);
  const [installed, setInstalled] = useState<string[]>([]);
  const [choice, setChoice] = useState<UseChoice | null>(null);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void installedLocal().then(setInstalled);
  }, []);
  useEffect(() => {
    if (!choice) setChoice(defaultChoice(review, item, servicesFor(keys, installed)));
  }, [installed, keys]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);
  // Follow the conversation as it grows, but not as it opens: the point
  // itself is what the writer looks at first.
  const grown = useRef(false);
  useEffect(() => {
    if (grown.current) end.current?.scrollIntoView({ block: "nearest" });
    grown.current = true;
  }, [thread.length, streaming?.text]);

  if (readOnly && thread.length === 0) return null;
  const last = thread[thread.length - 1];
  const send = () => {
    const t = draft.trim();
    if (!t || busy || !choice) return;
    setDraft("");
    void sendPointMessage(review.id, item, t, choice);
  };
  const shown = streaming?.text ?? "";

  return (
    <div className="thread">
      {thread.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="thread-msg thread-user">
            {m.content}
          </div>
        ) : (
          <div key={m.id} className="thread-msg thread-reviewer">
            <ReplyMarkdown content={m.content} sources={sources} />
            <div className="thread-foot">
              <span>{choiceLabel(m.provider, m.model)}</span>
              <button className="icon-btn" title="Copy" onClick={() => copyText(plain(m.content))}>
                <CopyIcon size={12} />
              </button>
            </div>
          </div>
        ),
      )}
      {streaming && <div className="thread-msg thread-reviewer">{shown ? <ReplyMarkdown content={shown} sources={sources} /> : <Thinking status={streaming.status} />}</div>}
      {!readOnly && last?.role === "user" && !streaming && (
        <div className="msg-retry">
          No reply yet.{" "}
          <button className="link" disabled={busy || !choice} onClick={() => choice && void retryPoint(review.id, item, choice)}>
            <RetryIcon size={12} /> Ask again
          </button>
        </div>
      )}
      {!readOnly && (
        <div className="thread-composer">
          <textarea
            ref={box}
            rows={1}
            value={draft}
            placeholder={thread.length ? "Reply to the reviewer…" : "Ask the reviewer…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="thread-tools">
            <ModelMenu value={choice} onChange={setChoice} installed={installed} />
            {last?.role === "assistant" && !streaming && (
              <button
                className="icon-btn"
                title="Ask again (with the model chosen)"
                disabled={busy || !choice}
                onClick={() => choice && void retryPoint(review.id, item, choice)}
              >
                <RetryIcon size={13} />
              </button>
            )}
            {streaming ? (
              <button className="send-btn small stop" title="Stop" onClick={stopReply}>
                <StopIcon size={13} />
              </button>
            ) : (
              <button className="send-btn small" title="Send (↩)" disabled={!draft.trim() || busy || !choice} onClick={send}>
                <SendIcon size={13} />
              </button>
            )}
          </div>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}
