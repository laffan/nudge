// Compare: the document as it stands, on the right, beside another text
// on the left: the clipboard's, the original (the document's first kept
// version) or any later version (lib/versions.ts). The comparison is
// version-diff's (github.com/laffan/verison-diff, ported unchanged into
// lib/diff/): sentence by sentence, each marked unchanged, edited (with
// the changed words picked out), removed or added; hovering a sentence
// lights its counterpart, and the two sides scroll together, anchored on
// matching sentences. The diff code is plain DOM, so it renders into the
// panes directly rather than through React.
import { useEffect, useRef, useState } from "react";
import { diffDocuments } from "../../lib/diff/index.js";
import { linkedSentences, renderSide } from "../../lib/diff/render.js";
import { contentBox, createScrollSync } from "../../lib/diff/scroll-sync.js";
import { reviewWhen } from "../../lib/ai/reviews";
import { updateCurrent } from "../../lib/documents";
import { toast, useApp, type CompareBase } from "../../lib/store";
import { versionLabel, withVersion } from "../../lib/versions";
import type { NudgeDoc } from "../../lib/types";
import { CloseIcon } from "../Icons";

type Side = "left" | "right";
const SIDES: Side[] = ["left", "right"];
// The diff engine is untyped JavaScript.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DiffResult = any;
type Stats = { equal: number; edited: number; added: number; removed: number; moved: number };

interface Clip {
  status: "reading" | "ready" | "failed";
  text: string;
}

function baseKey(b: CompareBase): string {
  return b.kind === "clipboard" ? "clipboard" : b.id;
}

function baseText(doc: NudgeDoc, b: CompareBase, clip: Clip): string {
  if (b.kind === "clipboard") return clip.text;
  return doc.versions.find((v) => v.id === b.id)?.content ?? "";
}

function StatsLine({ stats, same }: { stats: Stats | null; same: boolean }) {
  if (!stats) return <span className="cmp-stats" />;
  const parts: [string, number, string][] = (
    [
      ["ed", stats.edited, "edited"],
      ["ad", stats.added, "added"],
      ["rm", stats.removed, "removed"],
      ["mv", stats.moved, "moved"],
    ] as [string, number, string][]
  ).filter(([, n]) => n > 0);
  if (!parts.length) return <span className="cmp-stats">{same ? "No differences" : ""}</span>;
  return (
    <span className="cmp-stats" aria-live="polite">
      {parts.map(([cls, n, label]) => (
        <span key={cls} className={`cmp-stat ${cls}`}>
          {n} {label}
        </span>
      ))}
    </span>
  );
}

export function CompareDialog() {
  const base = useApp((s) => s.compare);
  const doc = useApp((s) => s.current);
  const setCompare = useApp((s) => s.setCompare);
  const [clip, setClip] = useState<Clip>({ status: "reading", text: "" });
  const [pasted, setPasted] = useState("");
  const [sync, setSync] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const bodies = { left: useRef<HTMLDivElement>(null), right: useRef<HTMLDivElement>(null) };
  const docs = { left: useRef<HTMLDivElement>(null), right: useRef<HTMLDivElement>(null) };
  const result = useRef<DiffResult>(null);
  const els = useRef<Record<Side, HTMLElement[]>>({ left: [], right: [] });
  const syncer = useRef<ReturnType<typeof createScrollSync> | null>(null);

  const close = () => setCompare(null);

  const readClipboard = async () => {
    setClip({ status: "reading", text: "" });
    try {
      const text = (await navigator.clipboard?.readText()) ?? "";
      setClip(text.trim() ? { status: "ready", text } : { status: "failed", text: "" });
    } catch {
      // No permission, or a webview without clipboard reading: paste instead.
      setClip({ status: "failed", text: "" });
    }
  };

  useEffect(() => {
    if (base?.kind === "clipboard") void readClipboard();
  }, [base?.kind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Scroll sync, anchored on the top and bottom of every aligned pair.
  useEffect(() => {
    const l = bodies.left.current;
    const r = bodies.right.current;
    if (!l || !r) return;
    const anchors = (): [number, number][] => {
      const res = result.current;
      if (!res) return [];
      const lRect = l.getBoundingClientRect();
      const rRect = r.getBoundingClientRect();
      const points: [number, number][] = [];
      for (const op of res.ops) {
        if (op.left.length === 0 || op.right.length === 0) continue;
        const lt = contentBox(els.current.left[op.left[0]], l, lRect);
        const lb = contentBox(els.current.left[op.left[op.left.length - 1]], l, lRect);
        const rt = contentBox(els.current.right[op.right[0]], r, rRect);
        const rb = contentBox(els.current.right[op.right[op.right.length - 1]], r, rRect);
        if (!lt || !lb || !rt || !rb) continue;
        points.push([lt.top, rt.top], [lb.bottom, rb.bottom]);
      }
      return points;
    };
    const s = createScrollSync(l, r, anchors);
    for (const side of SIDES) if (docs[side].current) s.observe(docs[side].current!);
    syncer.current = s;
    return () => {
      syncer.current = null;
    };
  }, []);

  useEffect(() => {
    syncer.current?.setEnabled(sync);
  }, [sync]);

  const left = doc && base ? baseText(doc, base, clip) : "";
  const leftReady = base?.kind !== "clipboard" || clip.status === "ready";
  const right = doc?.content ?? "";

  // Compare whenever either side changes.
  useEffect(() => {
    // Until the clipboard's text is in, the document shows on its own.
    const res = diffDocuments(leftReady ? left : right, right);
    result.current = leftReady ? res : null;
    for (const side of SIDES) if (docs[side].current) els.current[side] = renderSide(docs[side].current!, res, side) as unknown as HTMLElement[];
    setStats(leftReady ? res.stats : null);
    for (const side of SIDES) bodies[side].current?.scrollTo({ top: 0 });
    syncer.current?.refresh();
  }, [left, right, leftReady]);

  // Hover: a sentence and its counterpart(s) on the other side.
  useEffect(() => {
    let lit: HTMLElement[] = [];
    const clear = () => {
      for (const el of lit) el.classList.remove("hl");
      lit = [];
    };
    const cleanups = SIDES.map((side) => {
      const host = docs[side].current;
      if (!host) return () => {};
      const over = (e: MouseEvent) => {
        const s = (e.target as HTMLElement).closest<HTMLElement>(".s");
        if (!s || !result.current) return clear();
        if (lit.includes(s)) return;
        clear();
        const linked = linkedSentences(result.current, side, Number(s.dataset.i));
        for (const sd of SIDES)
          for (const i of linked[sd] as number[]) {
            const el = els.current[sd][i];
            if (el) {
              el.classList.add("hl");
              lit.push(el);
            }
          }
      };
      host.addEventListener("mouseover", over);
      host.addEventListener("mouseleave", clear);
      return () => {
        host.removeEventListener("mouseover", over);
        host.removeEventListener("mouseleave", clear);
      };
    });
    return () => cleanups.forEach((f) => f());
  }, []);

  if (!doc || !base) return null;
  const versions = [...doc.versions].reverse();
  const latest = doc.versions[doc.versions.length - 1];
  const savedAlready = latest?.content === doc.content;
  const original = doc.versions[0];

  return (
    <div className="dialog-scrim" onClick={close}>
      <div className="dialog compare" role="dialog" aria-label="Compare" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head cmp-head">
          <h2>Compare</h2>
          <StatsLine stats={stats} same={leftReady} />
          <label className="cmp-sync" title="Keep both sides scrolled to matching sentences">
            <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Sync scroll
          </label>
          <button
            className="btn small"
            disabled={savedAlready || !doc.content.trim()}
            title={savedAlready ? "The document is the same as its latest version" : "Keep the document as it is now as a version"}
            onClick={() => {
              updateCurrent((d) => withVersion(d, "saved"), { touch: false });
              toast("Kept as a version");
            }}
          >
            Save version
          </button>
          <button className="icon-btn" title="Close (Esc)" onClick={close}>
            <CloseIcon />
          </button>
        </div>
        <div className="cmp-panes">
          <section className="cmp-pane">
            <div className="cmp-pane-head">
              <select
                aria-label="Compare the document with"
                value={baseKey(base)}
                onChange={(e) => setCompare(e.target.value === "clipboard" ? { kind: "clipboard" } : { kind: "version", id: e.target.value })}
              >
                <option value="clipboard">Clipboard</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v === original ? `Original · ${reviewWhen(v.ts)}` : versionLabel(v, reviewWhen)}
                  </option>
                ))}
              </select>
              {base.kind === "clipboard" && clip.status !== "reading" && (
                <button className="link" onClick={() => void readClipboard()}>
                  Paste again
                </button>
              )}
            </div>
            <div className="cmp-body" ref={bodies.left} tabIndex={0}>
              {base.kind === "clipboard" && clip.status === "failed" && (
                <div className="cmp-paste">
                  <p className="hint">The clipboard couldn't be read, or it holds no text. Paste the text to compare here.</p>
                  <textarea
                    autoFocus
                    value={pasted}
                    placeholder="Paste here (⌘V)"
                    onChange={(e) => setPasted(e.target.value)}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text/plain");
                      if (text.trim()) {
                        e.preventDefault();
                        setClip({ status: "ready", text });
                      }
                    }}
                  />
                  <button className="btn small primary" disabled={!pasted.trim()} onClick={() => setClip({ status: "ready", text: pasted })}>
                    Compare
                  </button>
                </div>
              )}
              <div className="cmp-doc" ref={docs.left} hidden={!leftReady} />
            </div>
          </section>
          <section className="cmp-pane">
            <div className="cmp-pane-head">
              <span className="cmp-name">Your document now</span>
            </div>
            <div className="cmp-body" ref={bodies.right} tabIndex={0}>
              <div className="cmp-doc" ref={docs.right} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
