// The Compare button, beside Copy above the document, and its menu: the
// document as it stands against the clipboard's text, its original (the
// first version kept), or a later version. Each opens the Compare window
// (CompareDialog.tsx), where the other side can be changed.
import { useEffect, useState } from "react";
import { useApp } from "../../lib/store";
import { originalVersion } from "../../lib/versions";
import { CompareIcon } from "../Icons";

export function CompareButton() {
  const [menu, setMenu] = useState(false);
  const setCompare = useApp((s) => s.setCompare);
  const versions = useApp((s) => s.current?.versions ?? []);
  const content = useApp((s) => s.current?.content ?? "");
  const original = useApp((s) => (s.current ? originalVersion(s.current) : null));
  // The newest version that differs from the text now, else the newest.
  const earlier = [...versions].reverse().find((v) => v.content !== content) ?? versions[versions.length - 1];

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const open = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  return (
    <div className="compare-split">
      <button className="icon-btn" title="Compare…" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        <CompareIcon size={15} />
      </button>
      {menu && (
        <>
          <div className="menu-scrim" onClick={() => setMenu(false)} />
          <div className="menu compare-menu">
            <button onClick={open(() => setCompare({ kind: "clipboard" }))}>Compare with clipboard</button>
            <button disabled={!original} onClick={open(() => original && setCompare({ kind: "version", id: original.id }))}>
              Compare with original
              {!original && <span className="menu-note">none kept yet</span>}
            </button>
            <button disabled={!earlier} onClick={open(() => earlier && setCompare({ kind: "version", id: earlier.id }))}>
              Compare with version…
              {versions.length > 0 && <span className="menu-note">{versions.length}</span>}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
