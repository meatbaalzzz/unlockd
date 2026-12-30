/** The wall of badges and the dialog of an achievement. */
export const achievement = {
  "achievement.locked": "Locked",
  "achievement.unlocked": "Unlocked",
  "achievement.unlockedOn": "Unlocked on {date}",
  "achievement.rarity": "{n}% of players have it",
  "achievement.progression": "Progression",
  "achievement.win": "Win condition",
  "achievement.missable": "Missable",
} as const satisfies Record<string, string | readonly [string, string]>;
