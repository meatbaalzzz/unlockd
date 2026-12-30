import type { HTMLAttributes } from "react";
import type { PixelArt } from "../badges/pixels";
import { toPaths } from "../badges/pixels";
import type { Lang } from "../types";
import { tierLabel, type Tier } from "./tier";
import "./rarity.css";

const mark = (drawing: string): PixelArt => ({ rows: drawing.trim().split(/\s+/).map((r) => r.replaceAll(".", " ")), palette: { x: "currentColor" } });

// One shape per tier, so the colour is never the only difference.
const MARKS: Record<Tier, PixelArt> = {
  common: mark(".......  .......  ..xxx..  ..xxx..  ..xxx..  .......  ......."),
  uncommon: mark(".......  .xxxxx.  .x...x.  .x...x.  .x...x.  .xxxxx.  ......."),
  rare: mark("...x...  ..x.x..  .x...x.  x.....x  .x...x.  ..x.x..  ...x..."),
  epic: mark("...x...  ..xxx..  .xx.xx.  xx...xx  .xx.xx.  ..xxx..  ...x..."),
  legendary: mark("...x...  ...x...  ..xxx..  xxxxxxx  ..xxx..  ...x...  ...x..."),
};

/** Below it, two decimals say nothing. */
const LEAST = 0.01;

export interface TierLabelProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Renders nothing when null, so the result of `tierOf` can be passed as it comes. */
  tier: Tier | null;
  lang?: Lang;
  /** Percentage of players, written after the word when given. */
  rarity?: number | null;
}

export function TierLabel({ tier, lang = "en", rarity = null, className, ...rest }: TierLabelProps) {
  if (!tier) return null;
  return (
    <span {...rest} className={className ? `u-tier ${className}` : "u-tier"} data-tier={tier}>
      <svg viewBox="0 0 7 7" width="14" height="14" shapeRendering="crispEdges" fill="currentColor" aria-hidden="true">
        <path d={toPaths(MARKS[tier])[0]!.d} />
      </svg>
      {tierLabel(tier, lang)}
      {rarity === null ? null : <span className="u-tier__share u-count">{percent(rarity, lang)}</span>}
    </span>
  );
}

/** A percentage of players. A handful of them is never "0 %". */
export function percent(value: number, lang: Lang): string {
  const few = value > 0 && value < LEAST;
  const text = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: value < 1 ? 2 : 1 }).format((few ? LEAST : value) / 100);
  return few ? `<${text}` : text;
}
