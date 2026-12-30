const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * Marks the page while it is used with a pointer. When a page or a dialog closes, the focus goes back
 * to what opened it, and WebKit draws the ring there even after a click. The styles leave it out
 * then. Moving with the keyboard brings it back at once.
 */
export function watchPointer(root: HTMLElement = document.documentElement): () => void {
  const onPointer = () => void (root.dataset["input"] = "pointer");
  const onKey = ({ key, target }: KeyboardEvent) => {
    // Arrows also walk through a dialog or a text, without moving the focus.
    const moves = key === "Tab" || (ARROWS.has(key) && !(target as Element).closest?.("dialog, input, textarea"));
    if (moves) delete root.dataset["input"];
  };
  root.addEventListener("pointerdown", onPointer, true);
  root.addEventListener("keydown", onKey, true);
  return () => {
    root.removeEventListener("pointerdown", onPointer, true);
    root.removeEventListener("keydown", onKey, true);
  };
}
