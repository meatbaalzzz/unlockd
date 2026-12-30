import { percent } from "@unlockd/ui";
import type { AchievementSet } from "../client/types";
import type { I18n } from "./index";

/** How many players have it, as exactly as we know. Null when nothing is known. */
export function whoHasIt(rarity: number | null, unlocks: number | null, players: AchievementSet["players"], { t, lang }: I18n): string | null {
  if (unlocks === 0 || (unlocks === null && rarity === 0)) return t("achievement.rarity.nobody");
  if (unlocks !== null && players) {
    // A share that was rounded to nothing says less than the count.
    return t("achievement.rarity.count", { share: percent(rarity || (unlocks / players) * 100, lang), unlocks, players });
  }
  return rarity === null ? null : t("achievement.rarity", { share: percent(rarity, lang) });
}
