import { getMotionPreference } from "@unlockd/ui";

/**
 * The gestures of docs/DESIGN.md for whole pages. Everything here moves `transform` and
 * `opacity` through the browser's own animations, which leave no style behind and can be
 * replaced half way. To be exchanged for those of `@unlockd/ui`.
 */

/** The same curve as `--ease-out`, which moves the rail. */
const EASE = "cubic-bezier(0.22, 0.8, 0.36, 1)";
export const SLIP = 280;
const TRAVEL = 320;
const REDUCED = 120;

export function lessMotion(): boolean {
  const preference = getMotionPreference();
  return preference === "system" ? matchMedia("(prefers-reduced-motion: reduce)").matches : preference === "reduced";
}

const running = new WeakMap<Element, Animation[]>();

function stop(element: Element): void {
  for (const animation of running.get(element) ?? []) animation.cancel();
  running.delete(element);
}

function play(element: Element, ...tracks: [Keyframe[], KeyframeAnimationOptions][]): Animation[] {
  // jsdom, which draws nothing.
  if (typeof element.animate !== "function") return [];
  stop(element);
  const animations = tracks.map(([frames, options]) => element.animate(frames, { easing: EASE, fill: "backwards", ...options }));
  running.set(element, animations);
  return animations;
}

const APPEAR: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

/** Content replaced in place. */
export function fade(element: Element | null, duration = 200): void {
  if (element) play(element, [APPEAR, { duration: lessMotion() ? REDUCED : duration }]);
}

/** Something with a place comes in from its side. Opaque well before it stops, so that it reads at once. */
export function slip(element: Element | null, { x = 0, y = 0 }: { x?: number; y?: number }): void {
  if (!element) return;
  if (lessMotion()) return fade(element);
  play(
    element,
    [APPEAR, { duration: 200 }],
    [[{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: SLIP }],
  );
}

/**
 * A panel at the right edge comes in from outside the window, or goes back there, at the pace of
 * the page that makes room for it. Turns around half way from where it is.
 */
export function slide(element: HTMLElement | null, phase: "in" | "out", onDone: () => void = () => {}): void {
  if (!element || typeof element.animate !== "function") return onDone();
  if (lessMotion()) {
    if (phase === "in") return fade(element);
    return onDone();
  }
  // Its width, and the margin of the page.
  const outside = element.offsetWidth + 80;
  const from = running.has(element) ? new DOMMatrix(getComputedStyle(element).transform).m41 : phase === "in" ? outside : 0;
  const [animation] = play(element, [
    [{ transform: `translateX(${from}px)` }, { transform: phase === "in" ? "none" : `translateX(${outside}px)` }],
    { duration: SLIP, fill: phase === "in" ? "backwards" : "both" },
  ]);
  if (animation) animation.onfinish = onDone;
}

/** What something looked like and where, for after it is gone. */
export interface Snapshot {
  rect: DOMRect;
  node: HTMLElement;
}

const onScreen = ({ top, bottom, left, right, width }: DOMRect) =>
  width > 0 && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;

export function snapshot(element: Element | null): Snapshot | null {
  if (!(element instanceof HTMLElement)) return null;
  const rect = element.getBoundingClientRect();
  return onScreen(rect) ? { rect, node: element.cloneNode(true) as HTMLElement } : null;
}

let flight: (() => void) | null = null;

/**
 * What you press travels to its place on the next page. A copy flies over both pages, so that
 * neither has to wait, and `to` is hidden until it lands. Measures `to`: call it before moving
 * the page it is in. True if it took off.
 */
export function travel(from: Snapshot | null, to: HTMLElement | null): boolean {
  flight?.();
  if (!from || !to || lessMotion() || typeof to.animate !== "function") return false;
  const place = to.getBoundingClientRect();
  if (!onScreen(place)) return false;
  const { rect, node } = from;
  node.classList.add("flight");
  for (const side of ["left", "top", "width", "height"] as const) node.style[side] = `${place[side]}px`;
  document.body.append(node);
  to.style.visibility = "hidden";
  const start = `translate(${rect.left - place.left}px, ${rect.top - place.top}px) scale(${rect.width / place.width})`;
  const animation = node.animate([{ transform: start }, { transform: "none" }], { duration: TRAVEL, easing: EASE, fill: "both" });
  const land = () => {
    flight = null;
    animation.cancel();
    to.style.visibility = "";
    node.remove();
  };
  flight = land;
  animation.onfinish = land;
  return true;
}

/**
 * Lays the page out again once, and lets what was on screen glide from where it was. What ends
 * in another row fades in there instead: crossing the page would be noise.
 */
export function glide(items: readonly HTMLElement[], change: () => void): void {
  if (lessMotion()) return change();
  const before = items.map((item) => item.getBoundingClientRect());
  for (const item of items) stop(item);
  change();
  const after = items.map((item) => item.getBoundingClientRect());
  items.forEach((item, i) => {
    const [a, b] = [before[i]!, after[i]!];
    if (!onScreen(b)) return;
    const [x, y] = [a.left - b.left, a.top - b.top];
    if (!onScreen(a) || Math.abs(y) > b.height / 2) return void play(item, [APPEAR, { duration: 180, delay: 100 }]);
    const [wide, high] = [a.width / b.width, a.height / b.height];
    // Only what grows evenly is scaled; stretched letters look broken.
    const scale = Math.abs(wide - high) < 0.06 ? wide : 1;
    if (Math.abs(x) + Math.abs(y) < 1 && Math.abs(scale - 1) < 0.005) return;
    play(item, [
      [{ transform: `translate(${x}px, ${y}px) scale(${scale})`, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }],
      { duration: SLIP },
    ]);
  });
}
