// The history marks: a narrow strip down the left of the conversation with
// a short rule for each of its sections (lib/ai/topics.ts), the one in view
// drawn in the accent colour. Opened, it widens into a list, each rule the
// bullet of its section's label of a word or three, and pressing one
// scrolls the conversation back to where that section starts. Under the
// list, shown only while it is open, is the toggle that hides the guide's
// replies and leaves the writer's own messages. The toggle, the writer's
// next message, or opening another document brings them back
// (`repliesHidden` in lib/store.ts).
//
// It widens over the messages rather than pushing them aside, so nothing
// moves under the pointer. A mouse opens it by resting on it for a moment,
// so a pointer only passing through doesn't. A finger opens it with a tap
// (that tap does nothing else), and a tap outside closes it. The keyboard
// opens it by tabbing into it (chat.css).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { EyeIcon, EyeOffIcon } from "../Icons";

export interface Mark {
  key: string;
  label: string;
  /** The message (its data-msg) the mark scrolls to. */
  anchor: string;
}

const HOVER_DELAY_MS = 110;
/** How far below the top of the conversation a section's start may be and
 *  still count as the one being read. */
const READING_LINE = 48;

function anchorEl(scroller: HTMLElement, id: string): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(`[data-msg="${CSS.escape(id)}"]`);
}

function topIn(scroller: HTMLElement, el: HTMLElement): number {
  return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

export function HistoryMarks({
  marks,
  scroller,
  hidden,
  onToggle,
}: {
  marks: Mark[];
  scroller: RefObject<HTMLDivElement>;
  hidden: boolean;
  onToggle: () => void;
}) {
  const [active, setActive] = useState(0);
  const [openBy, setOpenBy] = useState<"hover" | "touch" | null>(null);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swallowClick = useRef(false);
  // Until a jump's scroll arrives, the mark pressed stays lit.
  const jumping = useRef<{ index: number; target: number; until: number } | null>(null);

  const track = useCallback(() => {
    const sc = scroller.current;
    if (!sc || !marks.length) return;
    const j = jumping.current;
    if (j) {
      const arrived = Math.abs(sc.scrollTop - j.target) <= 2;
      const waiting = Date.now() < j.until;
      if (arrived || !waiting) jumping.current = null;
      if (arrived || waiting) {
        setActive(j.index);
        return;
      }
    }
    let i = 0;
    // At the end (as near as the conversation follows itself), the last.
    if (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 60) i = marks.length - 1;
    else {
      const line = sc.scrollTop + READING_LINE;
      marks.forEach((m, k) => {
        const el = anchorEl(sc, m.anchor);
        if (el && topIn(sc, el) <= line) i = k;
      });
    }
    setActive(i);
  }, [marks, scroller]);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    let frame = 0;
    const onScroll = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          track();
        });
    };
    sc.addEventListener("scroll", onScroll, { passive: true });
    track();
    return () => {
      sc.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [scroller, track]);

  // A list longer than the strip scrolls, keeping the lit mark in view.
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>(".history-mark.active");
    if (!box || !el) return;
    if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop - 8;
    else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight + 8;
  }, [active, marks.length]);

  // Opened by a tap, it closes at a tap anywhere else.
  useEffect(() => {
    if (openBy !== "touch") return;
    const away = (e: PointerEvent) => {
      if (!nav.current?.contains(e.target as Node)) setOpenBy(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [openBy]);

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  const jump = (index: number) => {
    const sc = scroller.current;
    const el = sc && anchorEl(sc, marks[index].anchor);
    if (!sc || !el) return;
    const target = Math.min(Math.max(0, topIn(sc, el) - 12), sc.scrollHeight - sc.clientHeight);
    jumping.current = { index, target, until: Date.now() + 1200 };
    setActive(index);
    // Far off, most of the way is skipped: only the last stretch is scrolled.
    const near = sc.clientHeight * 0.6;
    if (Math.abs(target - sc.scrollTop) > near * 2) sc.scrollTop = target + (target < sc.scrollTop ? near : -near);
    sc.scrollTo({ top: target, behavior: "smooth" });
    if (openBy === "touch") setOpenBy(null);
  };

  return (
    <nav
      ref={nav}
      className={`history${openBy ? " open" : ""}`}
      aria-label="Sections of the conversation"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        hoverTimer.current = setTimeout(() => setOpenBy((o) => o ?? "hover"), HOVER_DELAY_MS);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        setOpenBy((o) => (o === "hover" ? null : o));
      }}
      onPointerDown={(e) => {
        swallowClick.current = false;
        if (e.pointerType === "mouse" || openBy) return;
        setOpenBy("touch");
        swallowClick.current = true;
      }}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onWheel={(e) => {
        // A list that doesn't scroll passes the wheel on to the conversation.
        const box = list.current;
        if (box && box.scrollHeight <= box.clientHeight) scroller.current?.scrollBy({ top: e.deltaY });
      }}
    >
      <div className="history-inner">
        <ol className="history-list" ref={list}>
          {marks.map((m, i) => (
            <li key={m.key}>
              <button className={`history-mark${i === active ? " active" : ""}`} aria-current={i === active ? "location" : undefined} onClick={() => jump(i)}>
                <span className="history-rule" />
                <span className="history-label">{m.label}</span>
              </button>
            </li>
          ))}
        </ol>
        <button
          className="history-toggle"
          aria-pressed={hidden}
          title={hidden ? "Show the guide's replies again" : "Hide the guide's replies, leaving only your messages"}
          onClick={onToggle}
        >
          {hidden ? <EyeIcon size={12} /> : <EyeOffIcon size={12} />}
          {hidden ? "Show replies" : "Hide replies"}
        </button>
      </div>
    </nav>
  );
}
