import { useEffect, useRef, type CSSProperties } from "react";
import { loop } from "../motion/loops";
import "./rarity.css";

export interface SparklesProps {
  tone?: "legendary" | "gold";
  /** CSS pixels per drawn pixel. Match the frame it sits on. */
  pixel?: number;
  /** Around a badge (3 sparks) or a cover (5). */
  shape?: "badge" | "cover";
  /** Holds the still frame. */
  still?: boolean;
  className?: string;
}

// Placed by hand on the frame, where light would catch it. [x %, y %, big, delay in seconds]
const PLACES = {
  badge: [[97, 6, 1, 0], [3, 78, 0, 1.3], [80, 99, 0, 2.2]],
  cover: [[96, 5, 1, 0], [2, 34, 0, 0.9], [99, 58, 0, 2.5], [6, 94, 1, 1.7], [72, 99, 0, 3.1]],
} as const;

/** Pixel sparkles over the nearest positioned ancestor. Decorative, and still unless they are seen. */
export function Sparkles({ tone = "legendary", pixel = 2, shape = "badge", still = false, className }: SparklesProps) {
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!still && root.current) return loop(root.current);
  }, [still]);
  return (
    <span
      ref={root}
      className={className ? `u-sparkles ${className}` : "u-sparkles"}
      data-tone={tone}
      style={{ "--u": `${pixel}px` } as CSSProperties}
      aria-hidden="true"
    >
      {PLACES[shape].map(([x, y, big, delay]) => (
        <i key={delay} data-big={big ? "" : undefined} style={{ left: `${x}%`, top: `${y}%`, "--delay": `${delay}s` } as CSSProperties} />
      ))}
    </span>
  );
}
