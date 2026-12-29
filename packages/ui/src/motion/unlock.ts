import { gsap } from "gsap";

export interface UnlockTimelineOptions {
  /** Rows of pixels in the badge. The fill climbs one row per step. */
  steps?: number;
  /** Seconds the colour takes to reach the top. */
  duration?: number;
  /** How far past 1 the badge swells before it settles. */
  overshoot?: number;
  reduced?: boolean;
}

/**
 * The signature: grey turns to colour, bottom to top, in pixel steps, then a small overshoot.
 *
 * `root` must contain `[data-unlock="colour"]` (the earned art, laid over the locked art) and
 * may contain `[data-unlock="edge"]` (the bright row that leads the fill). `<BadgeUnlock>`
 * renders exactly that. Labels on the result: "fill", "full" and "settled".
 */
export function unlockTimeline(
  root: Element,
  { steps = 16, duration = 0.64, overshoot = 0.12, reduced = false }: UnlockTimelineOptions = {},
): gsap.core.Timeline {
  const select = gsap.utils.selector(root);
  const colour = select('[data-unlock="colour"]');
  const edge = select('[data-unlock="edge"]');
  const tl = gsap.timeline();

  if (reduced) {
    return tl
      .addLabel("fill")
      .set(edge, { autoAlpha: 0 })
      .fromTo(colour, { opacity: 0, clipPath: "inset(0% 0% 0% 0%)" }, { opacity: 1, duration: 0.12, ease: "none" })
      .addLabel("full")
      .addLabel("settled");
  }

  const ease = `steps(${steps})`;
  tl.addLabel("fill")
    .fromTo(
      colour,
      { opacity: 1, clipPath: "inset(100% 0% 0% 0%)" },
      { clipPath: "inset(0% 0% 0% 0%)", duration, ease },
      "fill",
    )
    .fromTo(root, { scale: 1 }, { scale: 0.96, duration: duration * 0.9, ease: "power1.in" }, "fill")
    .addLabel("full")
    .to(root, { scale: 1 + overshoot, duration: 0.11, ease: "power2.out" }, "full")
    .to(root, { scale: 1, duration: 0.42, ease: "back.out(2.6)" })
    .addLabel("settled");

  if (edge.length > 0) {
    tl.fromTo(
      edge,
      { autoAlpha: 1, top: "100%" },
      { top: "0%", duration, ease },
      "fill",
    ).set(edge, { autoAlpha: 0 }, "full");
  }
  return tl;
}
