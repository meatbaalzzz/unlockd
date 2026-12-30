import { gsap } from "gsap";
import { useRef, type RefObject } from "react";
import { MOTION } from "../motion/gestures";
import { useLayout } from "../motion/layout";
import { prefersReducedMotion } from "../motion/motion";

/**
 * The mark that slides to the chosen option: put the ref on an absolutely placed element in `root`,
 * and `data-current` on the option. Until it has been measured, `data-measured` is missing from
 * `root` and the option itself should carry the look, as it does without scripts.
 */
export function useIndicator(root: RefObject<HTMLElement | null>, value: string): RefObject<HTMLSpanElement | null> {
  const mark = useRef<HTMLSpanElement>(null);
  const placed = useRef<string | null>(null);
  const spot = useRef("");

  useLayout(() => {
    const host = root.current;
    const element = mark.current;
    if (!host || !element) return;

    const where = () => {
      const option = host.querySelector<HTMLElement>("[data-current]");
      return option ? [option.offsetLeft, option.offsetTop, option.offsetWidth, option.offsetHeight].join() : "";
    };
    const place = (animate: boolean) => {
      const option = host.querySelector<HTMLElement>("[data-current]");
      const width = option?.offsetWidth ?? 0;
      const height = option?.offsetHeight ?? 0;
      spot.current = where();
      host.toggleAttribute("data-measured", width > 0);
      if (!option || width === 0) return;
      const to = { x: option.offsetLeft, y: option.offsetTop, scaleX: 1, scaleY: 1 };
      const read = (name: string) => Number(gsap.getProperty(element, name));
      const from = {
        x: read("x"), y: read("y"),
        scaleX: (element.offsetWidth * read("scaleX")) / width, scaleY: (element.offsetHeight * read("scaleY")) / height,
      };
      Object.assign(element.style, { width: `${width}px`, height: `${height}px` });
      if (animate && from.scaleX > 0 && !prefersReducedMotion()) {
        gsap.fromTo(element, from, { ...to, duration: MOTION.slipIn, ease: "power3.out", overwrite: true });
      } else gsap.set(element, { ...to, overwrite: true });
    };

    place(placed.current !== null && placed.current !== value);
    placed.current = value;
    if (typeof ResizeObserver === "undefined") return;
    // Fonts arriving, labels changing language, the window. The call every observer starts with
    // finds everything as it was, unless one of those came first.
    const observer = new ResizeObserver(() => {
      if (where() !== spot.current) place(false);
    });
    observer.observe(host);
    for (const option of host.children) if (option !== element) observer.observe(option);
    return () => observer.disconnect();
  }, [value]);

  return mark;
}
