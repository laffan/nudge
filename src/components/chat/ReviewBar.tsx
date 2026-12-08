// The review bar, attached under the goal: the latest review of the
// document (the Review button), and the way into the earlier ones.
//
// Each point of the latest review offers Work on this and Ignore. Ignore
// folds the point to its title, with Revisit to unfold it; the reviewer
// is told which points were ignored when it next reviews the document
// (lib/ai/context.ts), so it doesn't press them again.
//
// It folds in two tiers. The review as a whole opens and closes. Work on
// this on one of its points narrows the bar to that point alone, with Item
// complete and Stop working, and the point folds on its own to a single
// line, "Working on: …", so the conversation gets the room back while the
// writer works on it. Item complete marks the point done (greyed in the
// list) and Stop working leaves it as it was; either way the bar returns
// to the whole review. The point being worked on is kept in the document
// (NudgeDoc.working) and goes to the guide with each message
// (lib/ai/context.ts). Earlier reviews can be read, each with its time,
// but only the latest is worked from: a new review supersedes the last.
//
// Discuss on a point opens a conversation with the reviewer under it
// (ReviewThread.tsx); the point being worked on shows its conversation
// too. A review made with less than the whole document, or with sources
// cut short, opens with a notice saying so (lib/ai/access.ts).
import { useEffect, useRef, useState } from "react";
import { localLabel } from "../../lib/ai/localModels";
import { modelLabel } from "../../lib/ai/models";
import { latestReview, parseReview, reviewWhen, workingPoint } from "../../lib/ai/reviews";
import { updateCurrent } from "../../lib/documents";
import { useApp } from "../../lib/store";
import type { NudgeDoc, Review, Source } from "../../lib/types";
import { streamingVisible, summarizeAccess } from "../../lib/ai/access";
import { threadOf } from "../../lib/ai/reviewThread";
import { CheckIcon, ChevronIcon, ClockIcon, CopyIcon, ReplyIcon } from "../Icons";
import { copyText, plain, ReplyMarkdown, Thinking } from "./MessageBubble";
import { ReviewThread } from "./ReviewThread";

function reviewer(r: Review): string {
  if (r.provider === "local") return localLabel(r.model ?? "");
  return r.model ? modelLabel(r.model) : "";
}

/** Said of a review made without the attached PDFs (the Review menu). */
const WITHOUT = "without the attached PDFs";

/** Mark a point of a review complete or ignored, or take the mark off. */
function setMark(reviewId: string, item: number, mark: "done" | "ignored", on: boolean): void {
  const toggle = (list: number[] = []) => (on ? [...new Set([...list, item])].sort((a, b) => a - b) : list.filter((i) => i !== item));
  updateCurrent((d) => ({
    ...d,
    reviews: d.reviews.map((r) => (r.id !== reviewId ? r : { ...r, [mark]: toggle(r[mark]) })),
  }));
}

/** "2 of 6 complete · 1 ignored", or nothing while none are marked. */
function tally(r: Review, total: number): string {
  const ignored = r.ignored?.length ?? 0;
  const bits = [r.done.length ? `${r.done.length} of ${total} complete` : "", ignored ? `${ignored} ignored` : ""];
  return total ? bits.filter(Boolean).join(" · ") : "";
}

/** A review's overall sentences, its points (each with what can be done
 *  with it) and anything after them. */
function ReviewContent({
  review,
  sources,
  workable,
  talking = null,
  onTalk,
}: {
  review: Review;
  sources: Source[];
  workable: boolean;
  /** The point whose conversation with the reviewer is open. */
  talking?: number | null;
  onTalk?: (item: number | null) => void;
}) {
  const { intro, points, outro } = parseReview(review.content);
  if (points.length === 0) return <ReplyMarkdown content={review.content} sources={sources} />;
  return (
    <>
      {intro && <ReplyMarkdown content={intro} sources={sources} />}
      <ol className="review-points">
        {points.map((p, i) => {
          const done = review.done.includes(i);
          if (review.ignored?.includes(i)) {
            return (
              <li key={i} value={p.n} className="ignored">
                <span className="point-title">{p.title}</span>
                <span className="point-ignored">Ignored</span>
                {workable && (
                  <button className="link revisit" onClick={() => setMark(review.id, i, "ignored", false)}>
                    Revisit
                  </button>
                )}
              </li>
            );
          }
          return (
            <li key={i} value={p.n} className={done ? "done" : undefined}>
              <ReplyMarkdown content={p.text} sources={sources} />
              {workable && (
                <div className="point-tools">
                  {done ? (
                    <>
                      <span className="point-done">
                        <CheckIcon size={12} /> Complete
                      </span>
                      <button className="link" onClick={() => setMark(review.id, i, "done", false)}>
                        Reopen
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="take-up" onClick={() => updateCurrent((d) => ({ ...d, working: { reviewId: review.id, item: i } }))}>
                        Work on this
                      </button>
                      <button className="ignore" title="Fold this point away" onClick={() => setMark(review.id, i, "ignored", true)}>
                        Ignore
                      </button>
                    </>
                  )}
                  <DiscussButton review={review} item={i} open={talking === i} onClick={() => onTalk?.(talking === i ? null : i)} />
                </div>
              )}
              {workable && talking === i && <ReviewThread review={review} item={i} sources={sources} />}
              {!workable && <ReviewThread review={review} item={i} sources={sources} readOnly />}
              {!workable && done && (
                <div className="point-tools">
                  <span className="point-done">
                    <CheckIcon size={12} /> Complete
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {outro && <ReplyMarkdown content={outro} sources={sources} />}
    </>
  );
}

/** Opens the conversation with the reviewer under a point; says how many
 *  messages it holds. */
function DiscussButton({ review, item, open, onClick }: { review: Review; item: number; open: boolean; onClick: () => void }) {
  const n = threadOf(review, item).length;
  return (
    <button className={`take-up discuss${open ? " open" : ""}${n ? " has" : ""}`} aria-expanded={open} title="Talk with the reviewer about this point" onClick={onClick}>
      <ReplyIcon size={11} /> {open ? "Close" : n ? `Discuss · ${n}` : "Discuss"}
    </button>
  );
}

/** What the reviewer had of the document and sources, when it wasn't all
 *  of it (lib/ai/access.ts). */
function AccessNotice({ review }: { review: Review }) {
  const [open, setOpen] = useState(false);
  if (!review.access) return null;
  const a = summarizeAccess(review.access);
  if (a.level === "full") return null;
  return (
    <div className="access-notice" role="note">
      <button className="access-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`chev${open ? " open" : ""}`}>
          <ChevronIcon size={12} />
        </span>
        <span className="access-label">Limited view</span>
        <span className="access-short">{a.short}</span>
      </button>
      {open && (
        <ul className="access-details">
          {a.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Toggle({ open, onClick, children, title }: { open: boolean; onClick: () => void; children: React.ReactNode; title: string }) {
  return (
    <button className="review-toggle" aria-expanded={open} title={title} onClick={onClick}>
      <span className={`chev${open ? " open" : ""}`}>
        <ChevronIcon size={14} />
      </span>
      {children}
    </button>
  );
}

/** The earlier reviews, newest first, each opening to be read. */
function EarlierReviews({ reviews, sources }: { reviews: Review[]; sources: Source[] }) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <ul className="earlier-reviews">
      {[...reviews].reverse().map((r) => {
        const open = shown === r.id;
        const total = parseReview(r.content).points.length;
        return (
          <li key={r.id} className={open ? "open" : undefined}>
            <Toggle open={open} title={open ? "Close this review" : "Read this review"} onClick={() => setShown(open ? null : r.id)}>
              <span className="review-when">{reviewWhen(r.ts)}</span>
              <span className="review-meta">
                {reviewer(r)}
                {r.withSources === false && ` · ${WITHOUT}`}
                {tally(r, total) && ` · ${tally(r, total)}`}
              </span>
            </Toggle>
            {open && (
              <div className="earlier-body">
                <AccessNotice review={r} />
                <ReviewContent review={r} sources={sources} workable={false} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ReviewBar({ doc, sources }: { doc: NudgeDoc; sources: Source[] }) {
  const streaming = useApp((s) => (s.streaming && s.streaming.docId === doc.id && s.streaming.kind === "review" ? s.streaming : null));
  const latest = latestReview(doc);
  const working = workingPoint(doc);
  // Tier one, the review; tier two, the point being worked on.
  const [open, setOpen] = useState(false);
  const [pointOpen, setPointOpen] = useState(true);
  const [history, setHistory] = useState(false);
  const [talking, setTalking] = useState<number | null>(null);

  // A review as it arrives opens the bar, on the latest.
  const seen = useRef(latest?.id);
  useEffect(() => {
    if (latest && latest.id !== seen.current) {
      setOpen(true);
      setHistory(false);
      setTalking(null);
    }
    seen.current = latest?.id;
  }, [latest?.id]);
  useEffect(() => {
    if (streaming) {
      setOpen(true);
      setHistory(false);
    }
  }, [Boolean(streaming)]);
  // Starting on a point shows it whole.
  useEffect(() => {
    if (working) setPointOpen(true);
  }, [working?.review.id, working?.index]);

  if (streaming) {
    return (
      <div className="review-bar">
        <div className="review-bar-head">
          <span className="review-toggle static">
            <span className="review-label">Review</span>
            <span className="review-meta">Reviewing the document…</span>
          </span>
        </div>
        <div className="review-body">
          {streamingVisible(streaming.text) ? <ReplyMarkdown content={streamingVisible(streaming.text)} sources={sources} /> : <Thinking status={streaming.status} />}
        </div>
      </div>
    );
  }
  if (!latest) return null;

  if (working) {
    const { review, point, index, of } = working;
    const finish = (complete: boolean) => {
      if (complete) setMark(review.id, index, "done", true);
      updateCurrent((d) => ({ ...d, working: null }));
      setOpen(true);
      setHistory(false);
    };
    return (
      <div className="review-bar working">
        <div className="review-bar-head">
          <Toggle open={pointOpen} title={pointOpen ? "Fold this point" : "Show this point"} onClick={() => setPointOpen(!pointOpen)}>
            <span className="review-label">Working on</span>
            {pointOpen ? (
              <span className="review-meta">
                point {point.n} of {of} · {reviewWhen(review.ts)}
              </span>
            ) : (
              <span className="working-title">{point.title}</span>
            )}
          </Toggle>
        </div>
        {pointOpen && (
          <div className="review-body talking">
            <ReplyMarkdown content={point.text} sources={sources} />
            <ReviewThread review={review} item={index} sources={sources} />
          </div>
        )}
        {/* Outside the body, which scrolls: in a narrow or short window a
            long point would otherwise push these out of sight. */}
        <div className="working-actions">
          <button className="btn small primary" onClick={() => finish(true)}>
            <CheckIcon size={13} /> Item complete
          </button>
          <button className="btn small" onClick={() => finish(false)}>
            Stop working
          </button>
        </div>
      </div>
    );
  }

  const total = parseReview(latest.content).points.length;
  const earlier = doc.reviews.slice(0, -1);
  return (
    <div className="review-bar">
      <div className="review-bar-head">
        <Toggle open={open} title={open ? "Fold the review" : "Show the review"} onClick={() => setOpen(!open)}>
          <span className="review-label">Review</span>
          <span className="review-when">{history && open ? "Earlier reviews" : reviewWhen(latest.ts)}</span>
          {!history && tally(latest, total) && <span className="review-meta">{tally(latest, total)}</span>}
        </Toggle>
        {earlier.length > 0 && (
          <button
            className="link earlier-link"
            onClick={() => {
              setHistory(!(history && open));
              setOpen(true);
            }}
          >
            {history && open ? (
              "Latest review"
            ) : (
              <>
                <ClockIcon size={12} /> Earlier ({earlier.length})
              </>
            )}
          </button>
        )}
      </div>
      {open && (
        <div className={`review-body${talking !== null && !history ? " talking" : ""}`}>
          {history ? (
            <EarlierReviews reviews={earlier} sources={sources} />
          ) : (
            <>
              <AccessNotice review={latest} />
              <ReviewContent review={latest} sources={sources} workable talking={talking} onTalk={setTalking} />
              <div className="review-foot">
                <span>
                  Reviewed by {reviewer(latest)}
                  {latest.withSources === false && `, ${WITHOUT}`}
                  {latest.access && summarizeAccess(latest.access).level === "full" && ` · ${summarizeAccess(latest.access).short}`}
                </span>
                <button className="icon-btn" title="Copy the review" onClick={() => copyText(plain(latest.content))}>
                  <CopyIcon size={13} />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
