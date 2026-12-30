import type { Lang } from "../types";

export type Tier = "common" | "uncommon" | "rare" | "epic" | "legendary";

/** From most to least common. */
export const TIERS: readonly Tier[] = ["common", "uncommon", "rare", "epic", "legendary"];

/** `rarity` is the percentage of players who have it. A value on a limit is the more common tier. */
export function tierOf(rarity: number | null): Tier | null {
  if (rarity === null || Number.isNaN(rarity)) return null;
  if (rarity >= 50) return "common";
  if (rarity >= 20) return "uncommon";
  if (rarity >= 5) return "rare";
  if (rarity >= 1) return "epic";
  return "legendary";
}

const NAMES: Record<Lang, Record<Tier, string>> = {
  en: { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" },
  es: { common: "Común", uncommon: "Poco común", rare: "Raro", epic: "Épico", legendary: "Legendario" },
};

export function tierLabel(tier: Tier, lang: Lang = "en"): string {
  return NAMES[lang][tier];
}
