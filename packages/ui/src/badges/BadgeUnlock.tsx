import { useGSAP } from "@gsap/react";
import { useImperativeHandle, useRef, type Ref } from "react";
import { withMotion } from "../motion/motion";
import { unlockTimeline, type UnlockTimelineOptions } from "../motion/unlock";
import { Badge, type BadgeProps } from "./Badge";

export interface BadgeUnlockHandle {
  /** Resolves when the badge has settled, or as soon as it is interrupted. */
  play(): Promise<void>;
  /** Back to the resting state given by `unlocked`. */
  reset(): void;
}

export interface BadgeUnlockProps extends Omit<BadgeProps, "locked" | "ref"> {
  ref?: Ref<BadgeUnlockHandle>;
  /** What to show at rest: earned (default) or still locked. */
  unlocked?: boolean;
  /** Plays once on mount. */
  play?: boolean;
  options?: Omit<UnlockTimelineOptions, "reduced">;
}

/** A badge that can turn from grey to colour. Changing `unlocked` to true does not play it. */
export function BadgeUnlock({
  ref, unlocked = true, play = false, options, size = 64, id, art, src, lockedSrc, alt, loading = "eager", className, ...rest
}: BadgeUnlockProps) {
  const root = useRef<HTMLSpanElement>(null);
  const stop = useRef<() => void>(() => {});
  const source = { id, art, src, lockedSrc, loading };

  const run = (): Promise<void> => {
    stop.current();
    const element = root.current;
    if (!element) return Promise.resolve();
    return new Promise((resolve) => {
      const media = withMotion(element, (reduced) => {
        unlockTimeline(element, { ...options, reduced }).eventCallback("onComplete", () => resolve());
      });
      stop.current = () => {
        media.revert();
        resolve();
        stop.current = () => {};
      };
    });
  };

  useImperativeHandle(ref, () => ({ play: run, reset: () => stop.current() }));

  useGSAP(
    () => {
      if (play) void run();
      return () => stop.current();
    },
    { dependencies: [play] },
  );

  return (
    <span
      {...rest}
      ref={root}
      className={className ? `u-badge ${className}` : "u-badge"}
      style={{ ...rest.style, ["--badge-size" as string]: typeof size === "number" ? `${size}px` : size }}
    >
      <Badge {...source} locked size="100%" alt={alt ?? ""} />
      <span
        data-unlock="colour"
        className="u-badge-unlock__colour"
        style={{ clipPath: unlocked && !play ? "inset(0% 0% 0% 0%)" : "inset(100% 0% 0% 0%)" }}
        aria-hidden="true"
      >
        <Badge {...source} size="100%" />
      </span>
      <span data-unlock="edge" className="u-badge-unlock__edge" aria-hidden="true" />
    </span>
  );
}
