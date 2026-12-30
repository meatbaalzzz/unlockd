import { gsap } from "gsap";
import { useRef, type HTMLAttributes } from "react";
import { useLayout } from "./layout";
import { prefersReducedMotion } from "./motion";
import "./motion.css";

export interface CountUpProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  value: number;
  /** Where to start when it first appears. Without it, only later changes count. */
  from?: number;
  /** How to write it. Receives whole numbers unless `value` has decimals. */
  format?: (value: number) => string;
  /** Seconds. */
  duration?: number;
}

/** A number that climbs to its value. The text in the document is always the final one. */
export function CountUp({ value, from, format = String, duration = 0.7, className, ...rest }: CountUpProps) {
  const root = useRef<HTMLSpanElement>(null);
  const shown = useRef(from ?? value);
  const write = useRef(format);
  write.current = format;

  useLayout(() => {
    const element = root.current;
    if (!element || shown.current === value) return;
    if (prefersReducedMotion()) {
      shown.current = value;
      return;
    }
    const at = { n: shown.current };
    const draw = () => {
      shown.current = Number.isInteger(value) ? Math.round(at.n) : at.n;
      element.dataset["shown"] = write.current(shown.current);
    };
    draw();
    const tween = gsap.to(at, {
      n: value, duration, ease: "power3.out", onUpdate: draw,
      onComplete: () => {
        shown.current = value;
        delete element.dataset["shown"];
      },
    });
    return () => {
      tween.kill();
      delete element.dataset["shown"];
    };
  }, [value]);

  return (
    <span {...rest} ref={root} className={className ? `u-countup u-count ${className}` : "u-countup u-count"}>
      <span>{format(value)}</span>
    </span>
  );
}
