import type { Achievement, AchievementSet, Game, ProfileGame, ProfileUnlock, RaGame } from "../client/types";
import type { Progress } from "./app";
import type { ShownItem } from "./shown";

/** How far you are in a game. Each game is in one of them. */
export type Stage = "playing" | "beaten" | "completed";

export function stageOf({ total, unlocked, award }: ProfileGame): Stage {
  // A set that grew afterwards keeps its award.
  if (award === "completed" || award === "mastered" || (total > 0 && unlocked >= total)) return "completed";
  return award ? "beaten" : "playing";
}

export const GAME_ORDERS = ["recent", "left", "name"] as const;
export type GameOrder = (typeof GAME_ORDERS)[number];

/** `games` come with the latest unlock first. */
export function orderGames(games: readonly ProfileGame[], order: GameOrder): readonly ProfileGame[] {
  if (order === "recent") return games;
  // Finished ones have nothing left, and are not what somebody is looking for here.
  const left = (g: ProfileGame) => g.total - g.unlocked || Infinity;
  return [...games].sort((a, b) => (order === "left" && left(a) !== left(b) ? left(a) - left(b) : a.ra.title.localeCompare(b.ra.title)));
}

/**
 * The rarest of what is known. Nobody can be asked for the rarest of a whole account, so this
 * looks at the unlocks read so far and at the sets that happen to be here.
 */
export function rarest(unlocks: readonly ProfileUnlock[], sets: readonly AchievementSet[], limit: number): ShownItem[] {
  const found = new Map<number, ShownItem>();
  for (const { ra, achievements } of sets) {
    for (const achievement of achievements) if (achievement.unlocked) found.set(achievement.id, { achievement, ra });
  }
  for (const { achievement, ra } of unlocks) {
    if (!found.has(achievement.id) || achievement.rarity !== null) found.set(achievement.id, { achievement, ra });
  }
  const share = ({ achievement }: ShownItem) => achievement.rarity ?? 101;
  return [...found.values()]
    .sort((a, b) => share(a) - share(b) || (b.achievement.unlocked_at ?? 0) - (a.achievement.unlocked_at ?? 0) || a.achievement.id - b.achievement.id)
    .slice(0, limit);
}

/** A set with something left in it. */
export interface Goal {
  ra: RaGame;
  console: string | null;
  total: number;
  unlocked: number;
  /** When you last got something in it. */
  last: number | null;
  /** The same game on the shelf, if it is there. */
  own: Game | null;
}

/**
 * What is worth going for: the sets past their half, by what is left, and others only to make
 * three. Who has not started anything gets one that is on the shelf, ready to be played.
 */
export function goals(
  played: readonly ProfileGame[] | null, shelf: readonly Game[], progress: Readonly<Record<number, Progress>>,
): Goal[] {
  const own = new Map(shelf.flatMap((game) => (game.ra ? [[game.ra.game_id, game] as const] : [])));
  const all = new Map<number, Goal>();
  for (const [id, game] of own) {
    const known = progress[id];
    if (known) all.set(id, { ra: game.ra!, console: game.console?.name ?? null, total: known.total, unlocked: known.unlocked, last: game.last_played, own: game });
  }
  for (const { ra, console, total, unlocked, last_unlock_at: last } of played ?? []) {
    all.set(ra.game_id, { ra, console: console.name, total, unlocked, last, own: own.get(ra.game_id) ?? null });
  }
  const open = [...all.values()].filter((g) => g.total > g.unlocked);
  const started = open.filter((g) => g.unlocked > 0);
  if (started.length === 0) return open.filter((g) => g.own?.support === "ready" || g.own?.support === "live").slice(0, 1);
  const far = (g: Goal) => Number(g.unlocked * 2 < g.total);
  return started
    .sort((a, b) => far(a) - far(b) || (a.total - a.unlocked) - (b.total - b.unlocked) || (b.last ?? 0) - (a.last ?? 0))
    .filter((g, i) => i < 3 || (i < 4 && !far(g)));
}

/** What is missing in a set, the one most players manage first. */
export const missing = (set: AchievementSet): Achievement[] =>
  set.achievements.filter((a) => !a.unlocked).sort((a, b) => (b.rarity ?? 0) - (a.rarity ?? 0));

export interface DayGame {
  ra: RaGame;
  console: string;
  unlocks: ProfileUnlock[];
}

export interface Day {
  /** Its midnight, here. */
  at: number;
  count: number;
  games: DayGame[];
}

/** `unlocks` come newest first, and so do the days and what is in them. */
export function byDay(unlocks: readonly ProfileUnlock[]): Day[] {
  const days: Day[] = [];
  for (const unlock of unlocks) {
    const at = new Date(unlock.at).setHours(0, 0, 0, 0);
    let day = days.at(-1);
    if (day?.at !== at) days.push((day = { at, count: 0, games: [] }));
    let game = day.games.find((g) => g.ra.game_id === unlock.ra.game_id);
    if (!game) day.games.push((game = { ra: unlock.ra, console: unlock.console_name, unlocks: [] }));
    // Earned in both modes at once, it is still one achievement.
    const twin = game.unlocks.findIndex((u) => u.achievement.id === unlock.achievement.id);
    if (twin >= 0) {
      if (unlock.hardcore) game.unlocks[twin] = unlock;
      continue;
    }
    game.unlocks.push(unlock);
    day.count += 1;
  }
  return days;
}
