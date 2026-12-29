import type { Game } from "../client/types";
import type { Key, Vars } from "../i18n";
import type { Progress } from "./app";

export type Need =
  | { kind: "live" }
  | { kind: "progress"; progress: Progress }
  /** Nothing to do but play. */
  | { kind: "ready" }
  /** One thing is missing. `fixable` when the user can do it from here. */
  | { kind: "needs"; key: Key; vars?: Vars; fixable: boolean };

/** The one thing worth saying under a cover. The order is the order in which problems block. */
export function needOf(game: Game, progress: Readonly<Record<number, Progress>>): Need {
  if (game.support === "live") return { kind: "live" };
  if (game.support === "unsupported") {
    return game.console
      ? { kind: "needs", key: "need.unsupported", vars: { console: game.console.name }, fixable: false }
      : { kind: "needs", key: "need.unsupported.plain", fixable: false };
  }
  // Linking a ROM would not make this game work, so do not ask for one.
  if (game.support === "waiting") return { kind: "needs", key: "need.waiting", fixable: false };
  if (game.support === "unknown") return { kind: "needs", key: "need.unknown", fixable: false };
  const known = game.ra ? progress[game.ra.game_id] : undefined;
  if (known) return { kind: "progress", progress: known };
  // Ports usually say which ROM they run, so a game that has a set needs no file from us.
  if (!game.ra) {
    if (!game.rom) return { kind: "needs", key: "need.rom", fixable: true };
    if (game.rom.status === "missing") return { kind: "needs", key: "need.missing", fixable: true };
    if (game.rom.status === "unmatched") return { kind: "needs", key: "need.unmatched", fixable: true };
    if (game.rom.status === "unverified") return { kind: "needs", key: "need.unverified", fixable: false };
  }
  return { kind: "ready" };
}

export type LibraryFilter = "all" | "ready" | "attention";

export const matchesFilter = (need: Need, filter: LibraryFilter): boolean =>
  filter === "all" || (filter === "attention") === (need.kind === "needs");

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function searchGames(games: readonly Game[], query: string): Game[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return games.filter((game) => {
    const text = plain([game.name, game.ra?.title, game.project, game.console?.name].filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  });
}

/** What you are playing, then what you played last, then the rest by name. */
export function shelfOrder(games: readonly Game[]): Game[] {
  return [...games].sort(
    (a, b) =>
      Number(b.support === "live") - Number(a.support === "live") ||
      (b.last_played ?? 0) - (a.last_played ?? 0) ||
      a.name.localeCompare(b.name),
  );
}
