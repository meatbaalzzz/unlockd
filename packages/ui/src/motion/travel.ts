import { gsap } from "gsap";
import { prefersReducedMotion } from "./motion";
import "./motion.css";

type End = Element | DOMRect;

export interface Travel {
  /** Resolves on arrival, or as soon as it is cut short. */
  finished: Promise<void>;
  /** Ends it now, with both ends visible in their places. */
  revert(): void;
}

interface Flight extends Travel {
  ends: readonly End[];
  /** Where the traveller is at this moment. */
  now(): DOMRect;
}

const flights = new Set<Flight>();

const isElement = (end: End): end is Element => "getBoundingClientRect" in end;
const rectOf = (end: End): DOMRect => (isElement(end) ? end.getBoundingClientRect() : end);
const onScreen = (r: DOMRect): boolean =>
  r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

/**
 * Carries a picture from one place to another: the cover into its page, the badge into its dialog,
 * and back. A copy travels above everything while both ends keep their layout and their focus, so
 * either may move, scroll or unmount on the way. Pass a `DOMRect` for an end that will be gone.
 * Asking again in mid-air turns around from there. Null when there is no journey to make: reduced
 * motion, or an end that is missing or out of sight.
 */
export function travel(from: End | null, to: End | null, duration = 0.26): Travel | null {
  if (!from || !to || prefersReducedMotion()) return null;

  let start = rectOf(from);
  for (const flight of [...flights]) {
    if (!flight.ends.some((end) => end === from || end === to)) continue;
    start = flight.now();
    flight.revert();
  }
  if (!onScreen(start) || !onScreen(rectOf(to))) return null;

  // The larger end makes the sharper copy.
  const elements = [from, to].filter(isElement);
  const model = elements.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  if (!(model instanceof HTMLElement)) return null;
  const width = model.offsetWidth || model.getBoundingClientRect().width;
  const height = model.offsetHeight || model.getBoundingClientRect().height;
  const copy = portrait(model, width, height);
  (elements.map((e) => e.closest("dialog[open]")).find(Boolean) ?? document.body).append(copy);
  for (const element of elements) element.toggleAttribute("data-travelling", true);

  const at = { p: 0 };
  let now = start;
  const place = () => {
    const end = rectOf(to);
    if (at.p > 0 && !onScreen(end)) return flight.revert();
    const mix = (a: number, b: number) => a + (b - a) * at.p;
    now = new DOMRect(
      mix(start.left, end.left), mix(start.top, end.top), mix(start.width, end.width), mix(start.height, end.height),
    );
    gsap.set(copy, { x: now.left, y: now.top, scaleX: now.width / width, scaleY: now.height / height });
  };
  let arrive = () => {};
  const flight: Flight = {
    ends: [from, to],
    now: () => now,
    finished: new Promise((resolve) => (arrive = resolve)),
    revert: () => {
      if (!flights.delete(flight)) return;
      tween.kill();
      copy.remove();
      for (const element of elements) element.removeAttribute("data-travelling");
      arrive();
    },
  };
  flights.add(flight);
  const tween = gsap.to(at, { p: 1, duration, ease: "power3.out", onUpdate: place, onComplete: () => flight.revert() });
  place();
  return flight;
}

const KEPT = [
  "display", "position", "inset", "width", "height", "min-width", "max-width", "margin", "padding", "border-radius", "overflow", "background-color",
  "background-image", "background-size", "background-position", "object-fit", "image-rendering", "filter", "color",
];

/** A copy that looks the same outside the rules of its page. */
function portrait(model: HTMLElement, width: number, height: number): HTMLElement {
  const copy = model.cloneNode(true) as HTMLElement;
  const originals = [model, ...model.querySelectorAll<HTMLElement>("*")];
  [copy, ...copy.querySelectorAll<HTMLElement>("*")].forEach((element, i) => {
    element.removeAttribute("id");
    element.removeAttribute("data-travel");
    // Not the hundreds of paths inside a drawing.
    if (element.parentElement?.closest("svg")) return;
    const style = getComputedStyle(originals[i]!);
    for (const name of KEPT) element.style.setProperty(name, style.getPropertyValue(name));
  });
  copy.removeAttribute("data-travelling");
  copy.setAttribute("data-traveller", "");
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, { width: `${width}px`, height: `${height}px` });
  return copy;
}
