// The menu of earlier conversations, beside the goal: the snapshots put
// aside by Save & reset chat (lib/snapshots.ts), newest first, each under
// the name the model gave it from how its goal differed. Choosing one goes
// back to it (the conversation left is put aside in its place); each can
// be renamed in place, or deleted, with a second press to confirm.
import { useEffect, useRef, useState } from "react";
import { reviewWhen } from "../../lib/ai/reviews";
import { deleteSnapshot, renameSnapshot, restoreSnapshot } from "../../lib/snapshots";
import { useApp } from "../../lib/store";
import type { ChatSnapshot } from "../../lib/types";
import { CheckIcon, ChevronIcon, ClockIcon, PencilIcon, TrashIcon } from "../Icons";

function SnapshotRow({ snap, onPick }: { snap: ChatSnapshot; onPick: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(snap.name);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);
  // A second press deletes; the first arms it for a few seconds.
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(t);
  }, [confirm]);
  const save = () => {
    renameSnapshot(snap.id, name);
    setRenaming(false);
  };
  const turns = snap.messages.filter((m) => m.role === "user" && m.kind !== "kickoff").length;
  return (
    <li className={`snapshot-row${renaming ? " renaming" : ""}`}>
      {renaming ? (
        <div className="snapshot-rename">
          <input
            ref={input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") {
                setName(snap.name);
                setRenaming(false);
              }
            }}
            onBlur={save}
          />
          <button className="icon-btn" title="Save the name" onMouseDown={(e) => e.preventDefault()} onClick={save}>
            <CheckIcon size={13} />
          </button>
        </div>
      ) : (
        <button className="snapshot-pick" onClick={onPick} title={`Go back to this conversation\n\nIts goal: ${snap.goal}`}>
          <span className={`snapshot-name${snap.naming ? " naming" : ""}`}>{snap.name}</span>
          <span className="snapshot-meta">
            {reviewWhen(snap.ts)} · {turns} answer{turns === 1 ? "" : "s"}
          </span>
          <span className="snapshot-goal">{snap.goal}</span>
        </button>
      )}
      {!renaming && (
        <span className="snapshot-tools">
          <button
            className="icon-btn"
            title="Rename"
            onClick={() => {
              setName(snap.name);
              setRenaming(true);
            }}
          >
            <PencilIcon size={13} />
          </button>
          <button
            className={`icon-btn${confirm ? " armed" : ""}`}
            title={confirm ? "Press again to delete" : "Delete"}
            onClick={() => (confirm ? deleteSnapshot(snap.id) : setConfirm(true))}
          >
            <TrashIcon size={13} />
          </button>
        </span>
      )}
    </li>
  );
}

export function SnapshotMenu({ snapshots }: { snapshots: ChatSnapshot[] }) {
  const [open, setOpen] = useState(false);
  const busy = useApp((s) => Boolean(s.streaming));
  if (!snapshots.length) return null;
  return (
    <div className="snapshot-menu">
      <button className={`snapshot-toggle${open ? " open" : ""}`} title="Earlier conversations, saved when the goal changed" onClick={() => setOpen((o) => !o)}>
        <ClockIcon size={13} />
        <span>{snapshots.length}</span>
        <ChevronIcon size={11} />
      </button>
      {open && (
        <>
          <div className="menu-scrim" onClick={() => setOpen(false)} />
          <div className="snapshot-list">
            <div className="snapshot-head">Earlier conversations</div>
            <ul>
              {snapshots.map((s) => (
                <SnapshotRow
                  key={s.id}
                  snap={s}
                  onPick={() => {
                    if (busy) return;
                    restoreSnapshot(s.id);
                    setOpen(false);
                  }}
                />
              ))}
            </ul>
            <div className="snapshot-foot">Going back puts the conversation you're in aside here.</div>
          </div>
        </>
      )}
    </div>
  );
}
