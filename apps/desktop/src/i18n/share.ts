import type { AchievementSet } from "../client/types";
import type { I18n } from "./index";

/** A share of the players, written as `TierLabel` does. */
export const share = (rarity: number, lang: I18n["lang"]): string =>
  new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: rarity < 1 ? 2 : 1 }).format(rarity / 100);

/** How many players have it, as exactly as we know. Null when nothing is known. */
export function whoHasIt(rarity: number | null, unlocks: number | null, players: AchievementSet["players"], { t, lang }: I18n): string | null {
  if (unlocks === 0 || (unlocks === null && rarity === 0)) return t("achievement.rarity.nobody");
  if (unlocks !== null && players) {
    return t("achievement.rarity.count", { share: share(rarity ?? (unlocks / players) * 100, lang), unlocks, players });
  }
  return rarity === null ? null : t("achievement.rarity", { share: share(rarity, lang) });
}
