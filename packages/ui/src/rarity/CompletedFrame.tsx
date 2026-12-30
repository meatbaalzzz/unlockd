import type { CSSProperties, HTMLAttributes } from "react";
import { Sparkles } from "./Sparkles";
import "./rarity.css";

export interface CompletedFrameProps extends HTMLAttributes<HTMLSpanElement> {
  /** False leaves the cover as it is, in the same place in the tree. */
  complete?: boolean;
  /** CSS pixels per drawn pixel. 2 suits covers up to 200 px wide, 3 beyond. It overhangs 3 of them, 7 at the crest. */
  pixel?: number;
  /** False keeps the sparkles still. */
  animated?: boolean;
}

/** The gold frame of a completed set, around a 2:3 cover of any width. */
export function CompletedFrame({ complete = true, pixel = 2, animated = true, className, style, children, ...rest }: CompletedFrameProps) {
  return (
    <span
      {...rest}
      className={className ? `u-completed ${className}` : "u-completed"}
      data-complete={complete ? "" : undefined}
      style={{ ...style, "--u": `${pixel}px` } as CSSProperties}
    >
      {children}
      {complete ? <Sparkles tone="gold" shape="cover" pixel={pixel} still={!animated} /> : null}
    </span>
  );
}
