import { gsap } from "gsap";
import { Flip } from "gsap/Flip";
import { withMotion } from "./motion";

/**
 * Makes `to` start where `from` is and move into its own place: the cover you clicked
 * travelling into the modal. `from` is hidden meanwhile. With reduced motion it only fades.
 */
export function travel(from: Element | null, to: Element | null, duration = 0.26): gsap.MatchMedia | null {
  if (!from || !to) return null;
  gsap.registerPlugin(Flip);
  return withMotion(null, (reduced) => {
    if (reduced) {
      gsap.fromTo(to, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none", clearProps: "opacity" });
      return;
    }
    gsap.set(from, { visibility: "hidden" });
    const start = Flip.fit(to, from, { scale: true, getVars: true }) as gsap.TweenVars;
    gsap.from(to, {
      ...start,
      duration,
      ease: "power2.out",
      clearProps: "transform",
      onComplete: () => gsap.set(from, { clearProps: "visibility" }),
    });
  });
}
