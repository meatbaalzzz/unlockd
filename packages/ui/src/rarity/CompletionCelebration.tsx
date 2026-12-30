import { gsap } from "gsap";
import { useRef, useState, type ReactNode } from "react";
import { CountUp } from "../motion/CountUp";
import { useLayout } from "../motion/layout";
import { prefersReducedMotion } from "../motion/motion";
import { playCue } from "../toast/sound";
import { CompletedFrame } from "./CompletedFrame";
import "./celebration.css";

export interface CompletionCelebrationProps {
  /** The 2:3 cover. It fills its box. */
  art: ReactNode;
  /** What happened, such as "Set completed". Announced to screen readers together with `detail`. */
  title: string;
  /** The game. */
  detail?: string;
  /** Achievements in the set. Counts up under the title. */
  count?: number;
  /** Badge images of the set. The first sixteen fly in and become the frame. */
  badges?: readonly string[];
  sound?: boolean;
  /** 0 to 1. */
  volume?: number;
  /** Fills the window instead of the nearest positioned ancestor. */
  viewport?: boolean;
  /** Called once, when it has ended or has been skipped. Unmount it then. */
  onDone: () => void;
}

/** Seconds in which the badges hit the cover, and in which it starts to leave. */
const IMPACT = 1.12;
const LEAVE = 2.55;
const SPARKS = 14;

/** Sixteen places on a square ring, clockwise from the top left corner, in units of its half side. */
const RING = Array.from({ length: 16 }, (_, i) => {
  const along = ((i % 4) / 2) - 1;
  return [[along, -1], [1, along], [-along, 1], [-1, -along]][Math.floor(i / 4)] as [number, number];
});

/**
 * The one full celebration, 2.8 s. Plays when mounted, over its box but never in the way: clicks
 * and focus go through it, and any click or key also ends it.
 */
export function CompletionCelebration({
  art, title, detail, count, badges = [], sound = false, volume = 1, viewport = false, onDone,
}: CompletionCelebrationProps) {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const [said, setSaid] = useState("");
  const [counting, setCounting] = useState(false);

  useLayout(() => {
    const element = root.current;
    if (!element) return;
    const part = (name: string) => [...element.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)];
    const { width, height } = element.getBoundingClientRect();
    const wide = width > height * 1.5;
    element.toggleAttribute("data-wide", wide);
    const unit = Math.min(5, Math.max(2, Math.floor(Math.min(height / (wide ? 88 : 124), width / (wide ? 150 : 92)))));
    element.style.setProperty("--u", `${unit}px`);
    // A status region only speaks about what changes in it.
    setSaid([title, detail].filter(Boolean).join(". "));

    const reduced = prefersReducedMotion();
    const words = part("word");
    const tl = gsap.timeline({ onComplete: () => done.current() });
    tl.set(element, { visibility: "visible" }, 0);
    if (reduced) {
      tl.set(part("badge"), { opacity: 0 }, 0)
        .set(part("rays-a"), { opacity: 1 }, 0)
        .fromTo(element, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none" }, 0)
        .to(element, { opacity: 0, duration: 0.12, ease: "none" }, LEAVE);
    } else {
      const half = 34 * unit;
      const cover = part("cover");
      const tiles = part("badge");
      tl.fromTo(part("veil"), { opacity: 0 }, { opacity: 1, duration: 0.18, ease: "none" }, 0)
        .fromTo(cover, { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.24, ease: "back.out(1.6)" }, 0.04)
        .set([...part("frame"), ...part("rays-a"), ...part("rays-b"), ...part("spark"), ...part("flash")], { opacity: 0 }, 0);
      if (tiles.length > 0) {
        const place = (axis: 0 | 1) => (i: number) => RING[Math.floor((i * 16) / tiles.length)]![axis] * half;
        tl.set(tiles, { x: place(0), y: place(1) }, 0)
          .fromTo(tiles, { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.2, ease: "back.out(2.2)", stagger: { amount: 0.44 } }, 0.1)
          // A breath out before they fall in.
          .to(tiles, { x: (i) => place(0)(i) * 1.1, y: (i) => place(1)(i) * 1.1, duration: 0.16, ease: "power2.out" }, 0.74)
          .to(tiles, { x: 0, y: 0, scale: 0.4, duration: 0.2, ease: "power3.in", stagger: { amount: 0.05 } }, IMPACT - 0.24)
          .set(tiles, { opacity: 0 }, IMPACT);
      }
      tl.addLabel("impact", IMPACT)
        .set(part("frame"), { opacity: 1 }, IMPACT)
        .fromTo(part("flash"), { opacity: 1 }, { opacity: 0, duration: 0.24, ease: "steps(4)" }, IMPACT)
        .fromTo(cover, { scale: 1.16 }, { scale: 1, duration: 0.46, ease: "back.out(2.4)", immediateRender: false }, IMPACT);
      // Two drawings taking turns, as a console with no memory for a third would do it.
      for (let i = 0; i < 9; i++) {
        tl.set(part("rays-a"), { opacity: i % 2 ? 0 : 1 }, IMPACT + i * 0.14).set(part("rays-b"), { opacity: i % 2 ? 1 : 0 }, IMPACT + i * 0.14);
      }
      tl.fromTo(
        part("spark"),
        { opacity: 1, x: 0, y: 0 },
        {
          x: (i) => Math.cos((i / SPARKS) * 2 * Math.PI + 0.2) * (i % 2 ? 46 : 36) * unit,
          y: (i) => Math.sin((i / SPARKS) * 2 * Math.PI + 0.2) * (i % 2 ? 36 : 44) * unit,
          duration: 0.8, ease: "power3.out", immediateRender: false,
        },
        IMPACT,
      ).to(part("spark"), { opacity: 0, duration: 0.3, ease: "steps(3)" }, IMPACT + 0.55)
        .fromTo(
          words,
          { opacity: 0, [wide ? "x" : "y"]: 16 },
          { opacity: 1, [wide ? "x" : "y"]: 0, duration: 0.28, ease: "power3.out", stagger: 0.07 },
          IMPACT + 0.06,
        )
        .call(() => setCounting(true), [], IMPACT + 0.2)
        .to(element, { opacity: 0, duration: 0.24, ease: "none" }, LEAVE);
    }

    const silence = sound ? playCue("completed", volume) : () => {};
    const skip = () => {
      if (tl.time() < LEAVE) tl.pause().kill();
      else return;
      silence();
      gsap.to(element, { opacity: 0, duration: 0.12, ease: "none", onComplete: () => done.current() });
      forget();
    };
    const forget = () => {
      removeEventListener("pointerdown", skip, true);
      removeEventListener("keydown", skip, true);
    };
    addEventListener("pointerdown", skip, true);
    addEventListener("keydown", skip, true);
    // For tests and the gallery, which look at one moment of it.
    Object.assign(element, { timeline: tl });
    return () => {
      forget();
      silence();
      tl.revert();
      gsap.killTweensOf(element);
    };
  }, []);

  return (
    <div ref={root} className="u-celebration" data-viewport={viewport ? "" : undefined}>
      <span role="status" className="u-visually-hidden">{said}</span>
      <div data-part="veil" className="u-celebration__veil" />
      <div className="u-celebration__group" aria-hidden="true">
        <div className="u-celebration__stage">
          <i data-part="rays-a" className="u-celebration__rays" />
          <i data-part="rays-b" className="u-celebration__rays" />
          <div data-part="cover" className="u-celebration__cover">
            {art}
            <span data-part="flash" className="u-celebration__flash" />
            <CompletedFrame data-part="frame" className="u-celebration__frame" />
          </div>
          {Array.from({ length: SPARKS }, (_, i) => <i key={i} data-part="spark" className="u-celebration__spark" />)}
          {badges.slice(0, 16).map((src, i) => (
            <img key={i} data-part="badge" className="u-celebration__badge" src={src} alt="" draggable={false} />
          ))}
        </div>
        <div className="u-celebration__words">
          <strong data-part="word">{title}</strong>
          {detail ? <span data-part="word">{detail}</span> : null}
          {count ? (
            <span data-part="word" className="u-celebration__count u-count">
              <CountUp value={counting || prefersReducedMotion() ? count : 0} />/{count}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

