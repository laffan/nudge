// The handle between two columns (or, `axis="y"`, along the top of the
// conversation's composer): drag it to move the edge. Pointer events, so a
// finger on the iPad works as a mouse does; text selection is held off
// while the drag lasts.
import { useRef } from "react";

export function Resizer({ onDrag, onEnd, axis = "x" }: { onDrag: (delta: number) => void; onEnd?: () => void; axis?: "x" | "y" }) {
  const last = useRef(0);
  const at = (e: React.PointerEvent) => (axis === "x" ? e.clientX : e.clientY);
  const busy = axis === "x" ? "resizing" : "resizing-rows";
  return (
    <div
      className={axis === "x" ? "resizer" : "resizer rows"}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        last.current = at(e);
        document.body.classList.add(busy);
      }}
      onPointerMove={(e) => {
        if (!(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return;
        const d = at(e) - last.current;
        last.current = at(e);
        if (d) onDrag(d);
      }}
      onPointerUp={(e) => {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
        document.body.classList.remove(busy);
        onEnd?.();
      }}
    />
  );
}
