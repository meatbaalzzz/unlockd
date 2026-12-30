import { gsap } from "gsap";

export type MotionPreference = "system" | "full" | "reduced";

let preference: MotionPreference = "system";
const listeners = new Set<() => void>();

/** Overrides the operating system for every animation in this package. */
export function setMotionPreference(next: MotionPreference): void {
  if (next === preference) return;
  preference = next;
  // For what CSS animates on its own: see the tokens.
  if (typeof document !== "undefined") {
    if (next === "system") delete document.documentElement.dataset["motion"];
    else document.documentElement.dataset["motion"] = next;
  }
  for (const notify of listeners) notify();
}

export function getMotionPreference(): MotionPreference {
  return preference;
}

export function onMotionPreferenceChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const query = (): MediaQueryList | null =>
  typeof window === "undefined" || !window.matchMedia ? null : window.matchMedia("(prefers-reduced-motion: reduce)");

export function prefersReducedMotion(): boolean {
  return preference === "system" ? (query()?.matches ?? false) : preference === "reduced";
}

/** Hears both the preference of this package and the system's. */
export function onReducedMotionChange(listener: () => void): () => void {
  const media = query();
  media?.addEventListener("change", listener);
  const forget = onMotionPreferenceChange(listener);
  return () => {
    media?.removeEventListener("change", listener);
    forget();
  };
}

/**
 * For timelines that must follow the preference while they are alive. Runs `build` inside
 * gsap.matchMedia with `reduced` resolved, and again if the preference changes. Call `revert()` on
 * the result to stop it and undo every inline style it set.
 */
export function withMotion(
  scope: Element | null,
  build: (reduced: boolean) => void | (() => void),
): gsap.MatchMedia {
  const media = gsap.matchMedia(scope ?? undefined);
  if (preference !== "system") {
    const reduced = preference === "reduced";
    media.add("(min-width: 0px)", () => build(reduced));
    return media;
  }
  media.add(
    {
      reduce: "(prefers-reduced-motion: reduce)",
      // Always true, so a browser that does not know the first query still animates.
      any: "(min-width: 0px)",
    },
    (context) => build(Boolean(context.conditions?.["reduce"])),
  );
  return media;
}
