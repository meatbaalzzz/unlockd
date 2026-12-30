import { tierOf, TIERS, type Tier } from "@unlockd/ui";
import type { Achievement } from "../client/types";

export type Filter = "all" | "unlocked" | "locked";
export type Order = "mine" | "rarest" | "easiest" | "points";
export const FILTERS: readonly Filter[] = ["all", "unlocked", "locked"];
export const ORDERS: readonly Order[] = ["mine", "rarest", "easiest", "points"];

/** Among equals, the order of the set. What nobody knows goes last. */
const by = (value: (a: Achievement) => number | null) => (a: Achievement, b: Achievement) =>
  (value(a) ?? Infinity) - (value(b) ?? Infinity);

const COMPARE: Record<Order, (a: Achievement, b: Achievement) => number> = {
  // What you have comes first, so the colour grows from the top.
  mine: by((a) => (a.unlocked ? 0 : 1)),
  rarest: by((a) => a.rarity),
  easiest: by((a) => (a.rarity === null ? null : -a.rarity)),
  points: by((a) => -a.points),
};

/**
 * The achievements to show, in order. Those in `live` were unlocked while somebody was looking:
 * they stay where they were, so that the badge fills under their eyes instead of jumping away.
 */
export function arrange(achievements: readonly Achievement[], filter: Filter, order: Order, live: readonly number[] = []): Achievement[] {
  const now = new Map(achievements.map((a) => [a.id, a]));
  return achievements
    .map((a) => (live.includes(a.id) ? { ...a, unlocked: false } : a))
    .filter((a) => filter === "all" || (filter === "locked" ? !a.unlocked : now.get(a.id)!.unlocked))
    .sort(COMPARE[order])
    .map((a) => now.get(a.id)!);
}

/** What you are missing that most people have: the next ones you could get. */
export function withinReach(achievements: readonly Achievement[], live: readonly number[] = []): Achievement[] {
  return arrange(achievements, "locked", "easiest", live).filter((a) => a.rarity !== null).slice(0, 3);
}

/** How many you have of each tier that the set has, from common to legendary. */
export function tally(achievements: readonly Achievement[]): { tier: Tier; unlocked: number; total: number }[] {
  return TIERS.flatMap((tier) => {
    const all = achievements.filter((a) => tierOf(a.rarity) === tier);
    return all.length > 0 ? [{ tier, unlocked: all.filter((a) => a.unlocked).length, total: all.length }] : [];
  });
}
