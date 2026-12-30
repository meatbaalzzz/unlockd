import { createStore, type Store } from "./state/store";

export const SECTIONS = ["account", "integrations", "appearance", "notifications", "language", "general", "about"] as const;
export type Section = (typeof SECTIONS)[number];

export type Route =
  | { page: "library" }
  | { page: "profile" }
  | { page: "integrations" }
  | { page: "settings"; section: Section }
  /** A game of the library, by its library id. */
  | { page: "game"; id: string }
  /** Any game of RetroAchievements, on the shelf or not. The title is there before the set is. */
  | { page: "ra"; game_id: number; title: string };

export type Place = "library" | "profile" | "integrations" | "settings";

/** What the rail lists, from top to bottom. */
export const MENU: readonly Place[] = ["library", "profile", "integrations", "settings"];

const ORDER: Record<Place, number> = { library: 0, profile: 1, integrations: 2, settings: 3 };

export const placeOf = ({ page }: Route): Place | null => (page === "game" || page === "ra" ? null : page);

/** One stop on the way here, with what it looked like when it was left. */
export interface Entry {
  readonly id: number;
  readonly route: Route;
  /** Whatever the page wants to find again: see `useKept`. */
  readonly kept: Map<string, unknown>;
  scroll: number;
  /** The `data-opens` of what was pressed to go further. */
  origin: string | null;
}

/** Where a page comes from. Places are stacked like the rail; games live to their right. */
export type Move = "none" | "up" | "down" | "in" | "out";

export interface Trail {
  /** Never empty. The last one is on screen. */
  entries: readonly Entry[];
  move: Move;
}

const LONGEST = 50;

function moveBetween(from: Route, to: Route, back: boolean): Move {
  const [a, b] = [placeOf(from), placeOf(to)];
  if (a && b) return ORDER[b] > ORDER[a] ? "down" : ORDER[b] < ORDER[a] ? "up" : "none";
  if (a) return "in";
  if (b) return "out";
  return back ? "out" : "in";
}

export class History {
  readonly store: Store<Trail>;
  #serial = 0;

  constructor(start: Route = { page: "library" }) {
    this.store = createStore<Trail>({ entries: [this.#entry(start)], move: "none" });
  }

  #entry(route: Route): Entry {
    return { id: ++this.#serial, route, kept: new Map(), scroll: 0, origin: null };
  }

  get current(): Entry {
    return this.store.get().entries.at(-1)!;
  }

  go(route: Route, origin: string | null = null): void {
    const { entries } = this.store.get();
    this.current.origin = origin;
    this.store.set({ entries: [...entries, this.#entry(route)].slice(-LONGEST), move: moveBetween(this.current.route, route, false) });
  }

  /** Another view of the same page: nothing to come back to. */
  replace(route: Route): void {
    const { entries } = this.store.get();
    this.store.set({ entries: [...entries.slice(0, -1), { ...this.current, route }], move: "none" });
  }

  /** False when this is where it all began. */
  back(): boolean {
    const { entries } = this.store.get();
    const before = entries.at(-2);
    if (!before) return false;
    this.store.set({ entries: entries.slice(0, -1), move: moveBetween(this.current.route, before.route, true) });
    return true;
  }

  /** Forgets the way here. */
  reset(route: Route): void {
    this.store.set({ entries: [this.#entry(route)], move: "none" });
  }
}

/** The entry of the rail that a page belongs to: a game belongs to where it was opened from. */
export function homeOf(entries: readonly Entry[]): Place {
  return entries.reduce<Place>((home, { route }) => placeOf(route) ?? home, "library");
}
