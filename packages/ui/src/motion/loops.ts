import { onReducedMotionChange, prefersReducedMotion } from "./motion";

/** Decorations that may move at the same time. The rest hold their still frame. */
const LIMIT = 12;

const seen = new Map<Element, boolean>();
let observer: IntersectionObserver | null = null;
let forget: (() => void) | null = null;

function share(): void {
  // While you play, the window may be in sight on another screen. It must not cost the game anything.
  let left = document.hidden || !document.hasFocus() || prefersReducedMotion() ? 0 : LIMIT;
  for (const [element, visible] of seen) {
    const live = visible && left > 0;
    if (live) left--;
    element.toggleAttribute("data-live", live);
  }
}

function start(): void {
  observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (seen.has(target)) seen.set(target, isIntersecting);
    share();
  });
  document.addEventListener("visibilitychange", share);
  addEventListener("focus", share);
  addEventListener("blur", share);
  const unsubscribe = onReducedMotionChange(share);
  forget = () => {
    observer?.disconnect();
    observer = null;
    document.removeEventListener("visibilitychange", share);
    removeEventListener("focus", share);
    removeEventListener("blur", share);
    unsubscribe();
  };
}

/**
 * Lets an endless decoration run: `data-live` is on `element` while it is on screen, the window is
 * visible and active, motion is welcome and fewer than a dozen others are running. The CSS does the
 * rest.
 */
export function loop(element: Element): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  if (!observer) start();
  seen.set(element, false);
  observer?.observe(element);
  return () => {
    observer?.unobserve(element);
    seen.delete(element);
    element.removeAttribute("data-live");
    if (seen.size === 0) forget?.();
    else share();
  };
}
