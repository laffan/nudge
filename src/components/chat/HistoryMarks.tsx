// The history marks: a narrow column down the left of the conversation with
// a short rule for each of its sections (lib/ai/topics.ts), the one in view
// drawn in the accent colour. Opened, it widens into a list, each rule the
// bullet of its section's label of a word or three, and pressing one
// scrolls the conversation back to where that section starts. Under the
// list, shown only while it is open, is the toggle that hides the guide's
// replies and leaves the writer's own messages. The toggle, the writer's
// next message, or opening another document brings them back
// (`repliesHidden` in lib/store.ts).
//
// It widens in the layout, pushing the conversation to the right, while the
// labels fade in. The conversation rewraps as it narrows, so for the length
// of the transition the message being read is held where it was
// (`holdPlace`). A mouse opens it by resting on it for a moment, so a
// pointer only passing through doesn't, and closes it a moment after
// leaving. A finger opens it with a tap (that tap does nothing else), and a
// tap outside closes it. Tabbing into it opens it too.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { EyeIcon, EyeOffIcon } from "../Icons";

export interface Mark {
  key: string;
  label: string;
  /** The message (its data-msg) the mark scrolls to. */
  anchor: string;
}

type OpenBy = "hover" | "touch" | "focus";

const OPEN_DELAY_MS = 150;
const CLOSE_DELAY_MS = 120;
/** A little longer than the column's width transition (chat.css). */
const TRANSITION_MS = 300;
/** How far below the top of the conversation a section's start may be and
 *  still count as the one being read. */
const READING_LINE = 48;

function anchorEl(scroller: HTMLElement, id: string): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(`[data-msg="${CSS.escape(id)}"]`);
}

function topIn(scroller: HTMLElement, el: HTMLElement): number {
  return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

/** Where the reader is in the conversation, to come back to after its
 *  layout changes: its end, if they're at it; otherwise the first message
 *  (of those `which` matches) that starts in view, or failing that the one
 *  across the top, at the same distance from the top. Returns the function
 *  that scrolls back there. */
export function holdPlace(scroller: HTMLElement, which = "[data-msg]"): () => void {
  const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
  const top = scroller.getBoundingClientRect().top;
  let el: HTMLElement | null = null;
  let offset = 0;
  for (const m of scroller.querySelectorAll<HTMLElement>(which)) {
    const r = m.getBoundingClientRect();
    if (r.bottom <= top) continue;
    if (r.top >= top + scroller.clientHeight) break;
    [el, offset] = [m, r.top - top];
    if (r.top >= top) break;
  }
  return () => {
    if (atEnd) scroller.scrollTop = scroller.scrollHeight;
    else if (el?.isConnected) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
  };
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
  const [openBy, setOpenBy] = useState<OpenBy | null>(null);
  const openRef = useRef<OpenBy | null>(null);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(0);
  const swallowClick = useRef(false);
  // Until a jump's scroll arrives, the mark pressed stays lit.
  const jumping = useRef<{ index: number; target: number; until: number } | null>(null);

  const stopHolding = () => cancelAnimationFrame(holding.current);

  /** Open or close, holding the reader's place while the column's width,
   *  and so the conversation's, changes. */
  const change = useCallback(
    (next: OpenBy | null) => {
      const was = openRef.current;
      openRef.current = next;
      setOpenBy(next);
      const sc = scroller.current;
      if (!sc || Boolean(was) === Boolean(next)) return;
      const restore = holdPlace(sc);
      const until = performance.now() + TRANSITION_MS;
      cancelAnimationFrame(holding.current);
      const step = () => {
        restore();
        if (performance.now() < until) holding.current = requestAnimationFrame(step);
      };
      holding.current = requestAnimationFrame(step);
    },
    [scroller],
  );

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

  // A list longer than the column scrolls, keeping the lit mark in view.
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
      if (!nav.current?.contains(e.target as Node)) change(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [openBy, change]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      cancelAnimationFrame(holding.current);
    },
    [],
  );

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };

  const jump = (index: number) => {
    const sc = scroller.current;
    const el = sc && anchorEl(sc, marks[index].anchor);
    if (!sc || !el) return;
    stopHolding();
    const target = Math.min(Math.max(0, topIn(sc, el) - 12), sc.scrollHeight - sc.clientHeight);
    jumping.current = { index, target, until: Date.now() + 1200 };
    setActive(index);
    // Far off, most of the way is skipped: only the last stretch is scrolled.
    const near = sc.clientHeight * 0.6;
    if (Math.abs(target - sc.scrollTop) > near * 2) sc.scrollTop = target + (target < sc.scrollTop ? near : -near);
    sc.scrollTo({ top: target, behavior: "smooth" });
  };

  return (
    <nav
      ref={nav}
      className={`history${openBy ? " open" : ""}`}
      aria-label="Sections of the conversation"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        later(() => !openRef.current && change("hover"), openRef.current ? 0 : OPEN_DELAY_MS);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        if (openRef.current === "hover") later(() => change(null), CLOSE_DELAY_MS);
        else if (timer.current) clearTimeout(timer.current);
      }}
      onPointerDown={(e) => {
        swallowClick.current = false;
        if (e.pointerType === "mouse" || openRef.current) return;
        change("touch");
        swallowClick.current = true;
      }}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onFocus={(e) => {
        if (!openRef.current && e.target.matches(":focus-visible")) change("focus");
      }}
      onBlur={(e) => {
        if (openRef.current === "focus" && !nav.current?.contains(e.relatedTarget as Node | null)) change(null);
      }}
      onWheel={(e) => {
        // A list that doesn't scroll passes the wheel on to the conversation.
        const box = list.current;
        if (box && box.scrollHeight <= box.clientHeight) {
          stopHolding();
          scroller.current?.scrollBy({ top: e.deltaY });
        }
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
          <span>{hidden ? "Show replies" : "Hide replies"}</span>
        </button>
      </div>
    </nav>
  );
}
