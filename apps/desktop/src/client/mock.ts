import { BADGES, toDataUri, type BadgeData } from "@unlockd/ui";
import { ApiError, type Listener, type Transport } from "./client";
import type {
  Account, Achievement, AchievementSet, Console, DaemonEvent, Game, Kind, Methods, NewGame, QuiverGame, RaGame,
  Session, Settings, SettingsPatch, Status, Support,
} from "./types";

/**
 * An invented daemon for the browser and the tests. Every game, player and number in it is
 * made up. `http://localhost:5318/?scene=live&lang=es&look=bone`
 */

const HOUR = 3600;
const DAY = 86_400_000;

const CONSOLES = {
  snes: { id: 3, name: "Super Nintendo" },
  n64: { id: 2, name: "Nintendo 64" },
  md: { id: 1, name: "Mega Drive" },
  psx: { id: 12, name: "PlayStation" },
  gba: { id: 5, name: "Game Boy Advance" },
  gc: { id: 16, name: "GameCube" },
  wiiu: { id: 20, name: "Wii U" },
} satisfies Record<string, Console>;

interface Seed {
  name: string;
  console: Console | null;
  kind: Kind;
  support: Support;
  /** Badges in the set and how many are unlocked. Leave out for a game without a set. */
  set?: [total: number, unlocked: number];
  rom?: "matched" | "unmatched" | "missing" | "unverified" | null;
  hours?: number;
  proton?: boolean;
  manual?: boolean;
}

const SEEDS: readonly Seed[] = [
  { name: "Lantern of Ossel", console: CONSOLES.snes, kind: "recomp", support: "ready", set: [29, 17], hours: 21.4 },
  { name: "Copper Canyon Rally", console: CONSOLES.n64, kind: "recomp", support: "ready", set: [18, 18], hours: 9.2 },
  { name: "Tidebreaker 3", console: CONSOLES.snes, kind: "recomp", support: "ready", set: [24, 3], hours: 2.1 },
  { name: "The Clockwork Orchard", console: CONSOLES.n64, kind: "decomp", support: "waiting", set: [26, 9], hours: 14 },
  { name: "Moth Kingdom", console: CONSOLES.snes, kind: "recomp", support: "ready", set: [21, 12], hours: 6.8 },
  { name: "Paper Comet", console: CONSOLES.md, kind: "recomp", support: "ready", rom: null, hours: 0.4, manual: true },
  { name: "Gravel Saints", console: CONSOLES.psx, kind: "decomp", support: "waiting", rom: "unmatched", hours: 3.5 },
  { name: "Hollow Harbor", console: CONSOLES.gc, kind: "decomp", support: "waiting", set: [22, 0], proton: true },
  { name: "Nine Lives of Juno", console: CONSOLES.gba, kind: "port", support: "ready", set: [16, 11], hours: 7.7 },
  { name: "Starling", console: CONSOLES.n64, kind: "recomp", support: "waiting", rom: "missing", hours: 1.2 },
  { name: "Under a Velvet Sun", console: CONSOLES.wiiu, kind: "port", support: "unsupported", rom: null, hours: 30, proton: true },
  { name: "Quarry Quest", console: null, kind: "unknown", support: "unknown", rom: null, manual: true },
];

const EXTRA: readonly Seed[] = [
  { name: "Salt and Signal", console: CONSOLES.n64, kind: "recomp", support: "waiting" },
  { name: "Bramble Express", console: CONSOLES.snes, kind: "recomp", support: "waiting" },
  { name: "Kite Season", console: CONSOLES.gba, kind: "port", support: "waiting" },
];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const raId = (name: string) => 40_000 + [...name].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0);
const uris = new Map<string, [string, string]>();

function badgeUris(badge: BadgeData): [string, string] {
  const hit = uris.get(badge.id);
  if (hit) return hit;
  const made: [string, string] = [toDataUri(badge), toDataUri(badge, 4, true)];
  uris.set(badge.id, made);
  return made;
}

export type Scene =
  | "library" | "live" | "empty" | "slow" | "failing" | "offline" | "loggedout" | "onboarding" | "stopped" | "missing"
  | "broken" | "starting" | "warnings" | "noquiver" | "identifying" | "noset";

export interface MockOptions {
  scene?: Scene;
  lang?: Settings["language"];
  look?: Settings["appearance"];
  settings?: SettingsPatch;
  /** Milliseconds each answer takes. */
  delay?: number;
}

export class MockTransport implements Transport {
  readonly scene: Scene;
  readonly delay: number;
  /** Everything asked, for the tests. */
  readonly calls: { method: string; params: unknown }[] = [];
  readonly opened: string[] = [];
  readonly copied: string[] = [];
  nextPick: string | null = "/home/robin/roms/new-game.sfc";
  settings: Settings;
  account: Account | null;
  games: Game[];
  sessions: Session[] = [];
  sets = new Map<string, AchievementSet>();
  autostart = false;
  #listener: Listener | null = null;
  #serial = 0;

  constructor({ scene = "library", lang = "system", look = "graphite", settings = {}, delay = 0 }: MockOptions = {}) {
    this.scene = scene;
    this.delay = delay;
    const base: Settings = {
      language: lang,
      appearance: look,
      overlay: { enabled: true, position: "top-right", theme: "unlockd", opacity: 0.95, scale: 1, duration_ms: 5000, sound: false },
      quiver: { path: null, auto_sync: true },
      onboarded: scene !== "onboarding",
    };
    this.settings = {
      ...base, ...settings,
      overlay: { ...base.overlay, ...settings.overlay }, quiver: { ...base.quiver, ...settings.quiver },
    };
    this.account = scene === "loggedout" || scene === "onboarding" ? null : this.#robin();
    this.games = scene === "empty" || scene === "onboarding" ? [] : SEEDS.map((seed, i) => this.#game(seed, i));
    if (scene === "live") this.play("lantern-of-ossel");
    if (scene === "identifying" || scene === "noset") {
      this.play("tidebreaker-3");
      Object.assign(this.sessions[0]!, { state: scene === "noset" ? "no_set" : "identifying", unlocked: 0, total: 0 });
    }
  }

  // The part the screens see --------------------------------------------------

  async connect(listener: Listener) {
    this.#listener = listener;
    switch (this.scene) {
      case "stopped": return { state: "stopped" } as const;
      case "missing": return { state: "missing" } as const;
      case "starting": return { state: "starting" } as const;
      case "broken": return { state: "broken", detail: "/usr/bin/unlockd: exit status: 1" } as const;
      default: return { state: "up" } as const;
    }
  }

  async retry() {
    this.#listener?.connection({ state: "starting" });
    await this.#wait(600);
    this.#listener?.connection({ state: "up" });
  }

  async pick() {
    return this.nextPick;
  }

  async openLink(url: string) {
    this.opened.push(url);
  }

  async copy(text: string) {
    this.copied.push(text);
    await navigator.clipboard?.writeText(text).catch(() => {});
  }

  async call(method: string, params: unknown): Promise<unknown> {
    this.calls.push({ method, params });
    if (this.scene === "slow") return new Promise(() => {});
    await this.#wait(this.delay);
    const answer = this.#methods[method as keyof Methods] as ((params: unknown) => unknown) | undefined;
    if (!answer) throw { code: "bad_request", message: `unknown method ${method}` };
    // Through JSON, as in real life: nobody shares objects with the daemon.
    return JSON.parse(JSON.stringify((await answer(params)) ?? null)) as unknown;
  }

  #methods: { [M in keyof Methods]: (params: Methods[M][0]) => Methods[M][1] | Promise<Methods[M][1]> } = {
    "daemon.status": (): Status => {
      if (this.scene === "failing") throw new ApiError("io", "permission denied (os error 13)");
      return {
        version: "0.1.0",
        account: this.account,
        sessions: this.sessions,
        server: this.scene === "offline" ? "offline" : "online",
        warnings: this.scene === "warnings"
          ? ["library.json was damaged; it was set aside as library.json.damaged and an empty one was started"]
          : [],
      };
    },
    "daemon.shutdown": () => null,
    "account.login": async ({ username, password }) => {
      await this.#wait(this.delay * 4);
      if (this.scene === "offline") throw new ApiError("network", "timed out");
      if (password === "wrong") throw new ApiError("auth_failed", "Invalid User/Password combination");
      this.account = { ...this.#robin(), username, display_name: username };
      this.emit({ event: "account.changed", data: this.account });
      return this.account;
    },
    "account.logout": () => {
      this.account = null;
      this.emit({ event: "account.changed", data: null });
      return null;
    },
    "library.list": () => this.games,
    "library.add": (game: NewGame) => {
      const console = Object.values(CONSOLES).find((c) => c.id === game.console_id) ?? null;
      const added = this.#game(
        { name: game.name, console, kind: game.kind ?? "unknown", support: console ? "waiting" : "unknown", rom: game.rom ? "unmatched" : null, manual: true },
        this.games.length,
      );
      added.executable = game.executable ?? null;
      this.#library([...this.games, added]);
      return added;
    },
    "library.link_rom": ({ id, path }) => {
      const game = this.#find(id);
      const linked: Game = {
        ...game,
        rom: { path, hash: "0".repeat(32), status: "matched" },
        ra: { game_id: raId(game.name), title: game.name, icon_url: null },
      };
      this.sets.set(id, this.#makeSet(game.name, 20, 4));
      this.#library(this.games.map((g) => (g.id === id ? linked : g)));
      return linked;
    },
    "library.remove": ({ id }) => {
      this.#find(id);
      this.#library(this.games.filter((g) => g.id !== id));
      return null;
    },
    "library.launch": ({ id }) => {
      this.#find(id);
      return null;
    },
    "game.achievements": async ({ id }) => {
      await this.#wait(this.delay * 2);
      const game = this.#find(id);
      if (!this.account) throw new ApiError("not_logged_in", "log in to RetroAchievements first");
      if (this.scene === "offline") throw new ApiError("network", "timed out");
      const set = this.sets.get(id);
      if (!set) throw new ApiError("not_found", game.rom ? "RetroAchievements does not know this ROM" : "link the game's ROM to see its achievements");
      return set;
    },
    "quiver.detect": ({ path }) => {
      if (this.scene === "noquiver" && !path) return { found: false, path: null, games: [] };
      const known = new Set(this.games.map((g) => g.id));
      const games = [...EXTRA, ...SEEDS.filter((s) => !s.manual)].map((seed, i): QuiverGame => ({
        id: slug(seed.name), name: seed.name, project: slug(seed.name), kind: seed.kind, console: seed.console,
        installed: i !== 2, rom_path: null, art: { capsule: null, hero: null, logo: null }, already_added: known.has(slug(seed.name)),
      }));
      return { found: true, path: path ?? "/home/robin/.local/share/com.quiverlauncher.app", games };
    },
    "quiver.import": ({ ids }) => {
      const added = [...EXTRA, ...SEEDS]
        .filter((seed) => ids.includes(slug(seed.name)))
        .map((seed, i) => this.#game(seed, this.games.length + i));
      this.#library([...this.games, ...added]);
      return added;
    },
    "settings.get": () => this.settings,
    "settings.set": (patch) => {
      const now = this.settings;
      this.settings = {
        ...now, ...patch, overlay: { ...now.overlay, ...patch.overlay }, quiver: { ...now.quiver, ...patch.quiver },
      };
      this.emit({ event: "settings.changed", data: this.settings });
      return this.settings;
    },
    "overlay.preview": () => null,
    "autostart.get": () => ({ enabled: this.autostart, supported: true }),
    "autostart.set": ({ enabled }) => {
      this.autostart = enabled;
      return { enabled, supported: true };
    },
  };

  // The part only the console and the tests see -------------------------------

  emit(event: DaemonEvent): void {
    this.#listener?.event(JSON.parse(JSON.stringify(event)) as DaemonEvent);
  }

  stop(): void {
    this.sessions = [];
    this.#listener?.connection({ state: "stopped" });
  }

  /** Opens a session for a game, as if its port had just connected. */
  play(id: string): Session {
    const game: Game = { ...this.#find(id), support: "live", last_played: Date.now() };
    this.games = this.games.map((g) => (g.id === id ? game : g));
    const set = this.sets.get(id);
    const session: Session = {
      id: `session-${++this.#serial}`, game, port_name: `${game.name} Recompiled`, port_version: "1.4.2",
      state: set ? "active" : "no_set", message: null, ra: set?.ra ?? null, frames: 151_204, dropped_frames: 0,
      unlocked: set?.unlocked ?? 0, total: set?.achievements.length ?? 0, started_at: Date.now() - 42 * 60_000,
    };
    this.sessions = [...this.sessions, session];
    this.emit({ event: "session.started", data: session });
    this.emit({ event: "library.changed", data: this.games });
    return session;
  }

  /** Unlocks the next locked achievement of the newest session. */
  unlock(): Achievement | null {
    const session = this.sessions.at(-1);
    const set = session?.game && this.sets.get(session.game.id);
    const next = set?.achievements.find((a) => !a.unlocked);
    if (!session || !set || !next) return null;
    Object.assign(next, { unlocked: true, unlocked_at: Date.now() });
    set.unlocked += 1;
    set.earned_points += next.points;
    session.unlocked = set.unlocked;
    this.emit({ event: "achievement.unlocked", data: { session_id: session.id, achievement: next, game: session.game } });
    this.emit({ event: "session.updated", data: session });
    return next;
  }

  end(): void {
    const session = this.sessions.pop();
    if (!session) return;
    this.games = this.games.map((g) => (g.id === session.game?.id ? { ...g, support: "ready" } : g));
    this.emit({ event: "session.ended", data: session });
    this.emit({ event: "library.changed", data: this.games });
  }

  #wait(ms: number): Promise<void> {
    return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
  }

  #library(games: Game[]): void {
    this.games = games;
    this.emit({ event: "library.changed", data: games });
  }

  #find(id: string): Game {
    const game = this.games.find((g) => g.id === id);
    if (!game) throw new ApiError("not_found", "no such game");
    return game;
  }

  #robin(): Account {
    return { username: "robin", display_name: "robin", avatar_url: badgeUris(BADGES[21]!)[0], points: 1240, softcore_points: 3865 };
  }

  #spanish(): boolean {
    const { language } = this.settings;
    return language === "es" || (language === "system" && navigator.language.startsWith("es"));
  }

  #makeSet(name: string, total: number, unlocked: number): AchievementSet {
    const lang = this.#spanish() ? "es" : "en";
    const shift = raId(name) % BADGES.length;
    const ra: RaGame = { game_id: raId(name), title: name, icon_url: null };
    const achievements = Array.from({ length: total }, (_, i): Achievement => {
      const badge = BADGES[(i + shift) % BADGES.length]!;
      const [colour, grey] = badgeUris(badge);
      const done = i < unlocked;
      return {
        id: ra.game_id * 100 + i, ...badge[lang], points: badge.points, badge_url: colour, badge_locked_url: grey, unlocked: done,
        unlocked_at: done ? Date.now() - (unlocked - i) * 1.7 * DAY : null,
        rarity: Math.round(Math.max(1.2, 92 - i * 3.3 - (badge.points > 20 ? 14 : 0)) * 10) / 10,
        type: i === total - 1 ? "win" : i % 5 === 1 ? "progression" : i % 11 === 6 ? "missable" : null,
      };
    });
    const sum = (list: Achievement[]) => list.reduce((points, a) => points + a.points, 0);
    return { ra, achievements, total_points: sum(achievements), earned_points: sum(achievements.filter((a) => a.unlocked)), unlocked };
  }

  #game(seed: Seed, index: number): Game {
    const id = slug(seed.name);
    const rom = seed.rom === undefined ? "matched" : seed.rom;
    const set = seed.set ? this.#makeSet(seed.name, ...seed.set) : null;
    if (set) this.sets.set(id, set);
    return {
      id, name: seed.name, project: seed.manual ? null : `${id}-${seed.kind}`, kind: seed.kind, console: seed.console,
      source: seed.manual ? "manual" : "quiver", port_id: seed.support === "ready" ? id : null,
      executable: seed.manual ? null : `/home/robin/games/${id}/${seed.proton ? `${id}.exe` : id}`,
      runner: seed.proton ? "proton" : "native",
      rom: rom ? { path: `/home/robin/roms/${id}.${seed.console?.id === 3 ? "sfc" : "z64"}`, hash: rom === "matched" ? "9f".repeat(16) : null, status: rom } : null,
      ra: set?.ra ?? null, support: seed.support, art: { capsule: null, hero: null, logo: null },
      last_played: seed.hours ? Date.now() - (index + 1) * 2.3 * DAY : null, play_time: Math.round((seed.hours ?? 0) * HOUR),
    };
  }
}

export function mockFromUrl(search: string): MockTransport {
  const query = new URLSearchParams(search);
  return new MockTransport({
    scene: (query.get("scene") ?? "library") as Scene,
    lang: (query.get("lang") ?? "system") as Settings["language"],
    look: (query.get("look") ?? "graphite") as Settings["appearance"],
    settings: { overlay: { theme: (query.get("theme") ?? "unlockd") as Settings["overlay"]["theme"] } },
    delay: Number(query.get("delay") ?? 120),
  });
}
