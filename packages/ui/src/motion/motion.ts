import { gsap } from "gsap";

export type MotionPreference = "system" | "full" | "reduced";

let preference: MotionPreference = "system";
const listeners = new Set<() => void>();

/** Overrides the operating system for every animation in this package. */
export function setMotionPreference(next: MotionPreference): void {
  if (next === preference) return;
  preference = next;
  for (const notify of listeners) notify();
}

export function getMotionPreference(): MotionPreference {
  return preference;
}

export function onMotionPreferenceChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The one way this package animates. Runs `build` inside gsap.matchMedia with `reduced`
 * resolved, and again if the preference changes while it is alive. Call `revert()` on the
 * result to stop it and undo every inline style it set.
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
