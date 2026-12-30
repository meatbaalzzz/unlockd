import { gsap } from "gsap";
import { prefersReducedMotion } from "./motion";

export type Side = "left" | "right" | "top" | "bottom";
export type Phase = "in" | "out";

/** Seconds and pixels. The CSS half of these lives in tokens.css. */
export const MOTION = {
  fadeOut: 0.12, fadeIn: 0.2,
  slipOut: 0.18, slipIn: 0.28, slipBy: 16,
  popOut: 0.14, popIn: 0.22, popFrom: 0.96,
  reduced: 0.12,
} as const;

export interface GestureOptions {
  delay?: number;
  /** Seconds shared out among several targets. */
  stagger?: number;
  /** Not called when another gesture takes over first. */
  onDone?: () => void;
}

export interface Gesture {
  /** Stops where it is. The next gesture on the element continues from there. */
  stop(): void;
}

interface Pose { opacity: number; x?: number; y?: number; scale?: number }
type Target = Element | readonly Element[] | null;

const REST = { opacity: 1, x: 0, y: 0, scale: 1 };
const running = new WeakMap<Element, gsap.core.Tween>();

function perform(
  target: Target, phase: Phase, away: Pose, duration: number, ease: string, { delay = 0, stagger = 0, onDone }: GestureOptions,
): Gesture {
  const elements = target === null ? [] : Array.isArray(target) ? (target as Element[]) : [target as Element];
  if (elements.length === 0) {
    onDone?.();
    return { stop: () => {} };
  }
  const reduced = prefersReducedMotion();
  const pose = reduced ? { opacity: 0 } : away;
  // What is already on its way turns around from where it is; the rest starts from the pose.
  if (phase === "in") {
    const fresh = elements.filter((element) => (running.get(element)?.progress() ?? 1) === 1);
    if (fresh.length > 0) gsap.set(fresh, { ...REST, ...pose });
  }
  const tween = gsap.to(elements, {
    ...(phase === "in" ? REST : pose),
    duration: reduced ? MOTION.reduced : duration,
    ease: reduced ? "none" : ease,
    delay: reduced ? 0 : delay,
    overwrite: true,
    ...(stagger > 0 && !reduced ? { stagger: { amount: stagger } } : {}),
    onComplete: () => {
      for (const element of elements) if (running.get(element) === tween) running.delete(element);
      // Out keeps its pose, so nothing flashes before it is taken away.
      if (phase === "in") gsap.set(elements, { clearProps: "opacity,transform,translate,rotate,scale" });
      onDone?.();
    },
  });
  for (const element of elements) running.set(element, tween);
  return { stop: () => void tween.kill() };
}

/** Content replaced in place. */
export function fade(target: Target, phase: Phase, options: GestureOptions = {}): Gesture {
  return phase === "in"
    ? perform(target, phase, { opacity: 0 }, MOTION.fadeIn, "power1.out", options)
    : perform(target, phase, { opacity: 0 }, MOTION.fadeOut, "none", options);
}

/** Things with a place. `side` is where they live: they come from it and go back to it. */
export function slip(target: Target, phase: Phase, side: Side, options: GestureOptions = {}): Gesture {
  const by = (side === "left" || side === "top" ? -1 : 1) * MOTION.slipBy;
  const away = side === "left" || side === "right" ? { opacity: 0, x: by } : { opacity: 0, y: by };
  return phase === "in"
    ? perform(target, phase, away, MOTION.slipIn, "power3.out", options)
    : perform(target, phase, away, MOTION.slipOut, "power2.in", options);
}

/** Things that appear on top. Set `transform-origin` where they grow from a point. */
export function pop(target: Target, phase: Phase, options: GestureOptions = {}): Gesture {
  const away = { opacity: 0, scale: MOTION.popFrom };
  return phase === "in"
    ? perform(target, phase, away, MOTION.popIn, "back.out(1.6)", options)
    : perform(target, phase, away, MOTION.popOut, "power2.in", options);
}
