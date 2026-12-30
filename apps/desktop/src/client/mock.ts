import { BADGES, toDataUri, type BadgeData } from "@unlockd/ui";
import { paintScene } from "../art/scene";
import type { Route, Section } from "../routes";
import { ApiError, type Listener, type Transport } from "./client";
import { PLAYERS, REMARKS } from "./mock-data";
import { merge } from "./patch";
import type {
  Account, Achievement, AchievementDetail, AchievementSet, Award, Comment, Comments, Console, DaemonEvent, Game, Kind,
  Master, Methods, NewGame, Pictures, Profile, ProfileGame, ProfileUnlock, QuiverGame, RaGame, RecentUnlock, Session, Settings, SettingsPatch, Status, Support,
  Unlocks, Week,
} from "./types";

/**
 * An invented daemon for the browser and the tests. Every game, player and number in it is
 * made up. `http://localhost:5318/?scene=live&lang=es&look=bone`
 * and, to start somewhere else, `&page=game&id=lantern-of-ossel`, `&page=ra&title=Glass+Pilot`,
 * `&page=profile` or `&page=settings&section=language`.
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
  { name: "Nine Lives of Juno", console: CONSOLES.gba, kind: "port", support: "ready", set: [16, 15], hours: 7.7 },
  { name: "Starling", console: CONSOLES.n64, kind: "recomp", support: "waiting", rom: "missing", hours: 1.2 },
  { name: "Under a Velvet Sun", console: CONSOLES.wiiu, kind: "port", support: "unsupported", rom: null, hours: 30, proton: true },
  { name: "Quarry Quest", console: null, kind: "unknown", support: "unknown", rom: null, manual: true },
];

const EXTRA: readonly Seed[] = [
  { name: "Salt and Signal", console: CONSOLES.n64, kind: "recomp", support: "waiting" },
  { name: "Bramble Express", console: CONSOLES.snes, kind: "recomp", support: "waiting" },
  { name: "Kite Season", console: CONSOLES.gba, kind: "port", support: "waiting" },
];

/** Played somewhere else: in the profile, not on the shelf. */
const ELSEWHERE: readonly { name: string; console: Console; set: [total: number, unlocked: number]; award?: Award; daysAgo: number }[] = [
  { name: "Ember and Oar", console: CONSOLES.snes, set: [27, 27], award: "completed", daysAgo: 64 },
  { name: "Pocket Cartographer", console: CONSOLES.gba, set: [14, 13], daysAgo: 19 },
  { name: "Night Bus to Meridian", console: CONSOLES.psx, set: [28, 21], award: "beaten-softcore", daysAgo: 41 },
  { name: "Thimble Knights", console: CONSOLES.md, set: [22, 6], daysAgo: 118 },
  { name: "Glass Pilot", console: CONSOLES.n64, set: [19, 19], award: "mastered", daysAgo: 230 },
  { name: "Little Weather", console: CONSOLES.gba, set: [25, 1], daysAgo: 305 },
];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const raId = (name: string) => 40_000 + [...name].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0);
/** The same number for the same words, so that nothing changes between two looks. */
const pick = (seed: number, size: number) => ((Math.imul(seed, 2654435761) >>> 0) % 9973) % size;
const HOUR_MS = 3_600_000;
const COMMENTS_PAGE = 20;
const UNLOCKS_PAGE = 40;
const uris = new Map<string, [string, string]>();

function badgeUris(badge: BadgeData): [string, string] {
  const hit = uris.get(badge.id);
  if (hit) return hit;
  const made: [string, string] = [toDataUri(badge), toDataUri(badge, 4, true)];
  uris.set(badge.id, made);
  return made;
}

/** A piece of a painted scene. */
function crop(name: string, shape: "cover" | "wide", width: number, height: number, spine = 0): string {
  const { rows, palette, band } = paintScene(name, shape);
  const cut = rows.slice(0, height).map((row) => "#".repeat(spine) + row.slice(0, width - spine));
  const used = new Set(cut.join(""));
  return toDataUri({ rows: cut, palette: Object.fromEntries(Object.entries({ ...palette, "#": band }).filter(([key]) => used.has(key))) });
}

/** Boxes come in every shape: lying down, square and standing. */
function photos(name: string): Pictures {
  const [shape, width, height] = ([["wide", 80, 56], ["wide", 56, 56], ["cover", 48, 66]] as const)[name.length % 3]!;
  return { boxart_url: crop(name, shape, width, height, 5), title_url: crop(name, "wide", 64, 56), screenshot_url: crop(`${name} 1-1`, "wide", 64, 56) };
}

export type Scene =
  | "library" | "live" | "empty" | "slow" | "failing" | "offline" | "loggedout" | "onboarding" | "stopped" | "missing"
  | "broken" | "starting" | "warnings" | "noquiver" | "identifying" | "noset"
  /** Without a web API key. */
  | "nokey"
  /** An account that has not unlocked anything yet. */
  | "newcomer"
  /** Other people's activity switched off, as in what gets published. */
  | "private";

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
  /** By library id. */
  sets = new Map<string, AchievementSet>();
  /** Sets of the games that are only in the profile, by RetroAchievements id. */
  elsewhere = new Map<number, AchievementSet>();
  autostart = false;
  #listener: Listener | null = null;
  #serial = 0;

  constructor({ scene = "library", lang = "system", look = "graphite", settings = {}, delay = 0 }: MockOptions = {}) {
    this.scene = scene;
    this.delay = delay;
    const base: Settings = {
      language: lang,
      appearance: look,
      overlay: { enabled: true, position: "top-right", theme: "unlockd", opacity: 0.95, scale: 1, duration_ms: 5000, sound: false, volume: 0.85, duck: false,
        challenges: { enabled: true, position: "bottom-right", theme: null, detail: "title", opacity: 0.85, scale: 1 },
      },
      quiver: { path: null, auto_sync: true },
      onboarded: scene !== "onboarding",
    };
    this.settings = merge(base, settings);
    this.account = scene === "loggedout" || scene === "onboarding" ? null : this.#robin();
    this.games = scene === "empty" || scene === "onboarding" ? [] : SEEDS.map((seed, i) => this.#game(seed, i));
    for (const { name, set, daysAgo } of ELSEWHERE) this.elsewhere.set(raId(name), { ...this.#makeSet(name, set[0], this.#has(set[1]), daysAgo), ...photos(name) });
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

  #comments(about: number, total: number, offset: number): Comments {
    const comments = Array.from({ length: Math.min(COMMENTS_PAGE, Math.max(0, total - offset)) }, (_, i): Comment => {
      const nth = offset + i;
      const user = PLAYERS[(pick(about, 20) + nth * 3) % PLAYERS.length]!;
      return { user, avatar_url: this.#avatar(user), at: Date.now() - (nth * nth + 1) * 1.3 * DAY, text: REMARKS[(about + nth * 4) % REMARKS.length]! };
    });
    const next = offset + comments.length;
    return { comments, total, next: next < total ? next : null };
  }

  #community(): void {
    if (this.scene === "private") throw new ApiError("unsupported", "other people's activity is switched off");
    this.#withKey();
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
        community: this.scene !== "private",
        can_duck: this.scene !== "private",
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
    "account.set_web_key": async ({ key }) => {
      await this.#wait(this.delay * 4);
      if (!this.account) throw new ApiError("not_logged_in", "log in to RetroAchievements first");
      if (key !== null) {
        if (this.scene === "offline") throw new ApiError("network", "timed out");
        if (key === "wrong") throw new ApiError("auth_failed", "RetroAchievements rejected the key");
      }
      this.account = { ...this.account, web_api: key !== null };
      this.emit({ event: "account.changed", data: this.account });
      return this.account;
    },
    "profile.get": (): Profile => {
      const account = this.#withKey();
      return {
        username: account.username, avatar_url: account.avatar_url, motto: "One more room and then bed",
        member_since: Date.UTC(2019, 3, 14), softcore_points: account.softcore_points, points: account.points, true_points: 2914,
        rank: { position: 48_212, of: 121_904 }, last_game: this.#profileGames()[0]?.ra ?? null,
        rich_presence: "Reading the note in the old mill",
      };
    },
    "profile.games": () => {
      this.#withKey();
      return this.#profileGames();
    },
    "profile.unlocks": ({ before }): Unlocks => {
      this.#withKey();
      const all = this.#profileGames().flatMap(({ ra, console, unlocked_hardcore }) =>
        this.#raSet(ra.game_id).achievements
          .filter((a) => a.unlocked)
          .map((achievement): ProfileUnlock => ({
            achievement, ra, console_name: console.name, at: achievement.unlocked_at ?? 0, hardcore: unlocked_hardcore > 0,
          })));
      const older = all.sort((a, b) => b.at - a.at).filter((u) => before === undefined || u.at < before);
      const unlocks = older.slice(0, UNLOCKS_PAGE);
      return { unlocks, next: older.length > unlocks.length ? unlocks.at(-1)!.at : null };
    },
    "ra.set": ({ game_id }) => {
      this.#withKey();
      return this.#raSet(game_id);
    },
    "achievement.detail": async ({ id }): Promise<AchievementDetail> => {
      await this.#wait(this.delay * 2);
      this.#withKey();
      const { set, achievement } = this.#achievement(id);
      const unlocks = achievement.unlocks ?? 0;
      return {
        id, author: PLAYERS[1 + pick(set.ra.game_id, 19)]!,
        created_at: Date.UTC(2021, pick(id, 12), 1 + pick(id, 27)), modified_at: Date.UTC(2023, pick(id + 3, 12), 1 + pick(id + 5, 27)),
        unlocks, unlocks_hardcore: Math.round(unlocks * 0.38), players: set.players ?? 0,
      };
    },
    "achievement.recent": async ({ id }): Promise<RecentUnlock[]> => {
      await this.#wait(this.delay * 2);
      this.#community();
      const { username, avatar_url } = this.#withKey();
      const { achievement } = this.#achievement(id);
      const unlocks = achievement.unlocks ?? 0;
      const others = Array.from({ length: Math.min(12, unlocks) }, (_, i) => {
        const user = PLAYERS[1 + ((pick(id, 19) + i) % (PLAYERS.length - 1))]!;
        const gap = 1 + pick(id + i, 9);
        return { user, avatar_url: this.#avatar(user), at: Date.now() - (i + 1) * gap * (100 / (achievement.rarity ?? 50)) * HOUR_MS, hardcore: pick(id + i * 7, 5) > 2 };
      });
      const mine = achievement.unlocked_at === null ? [] : [{ user: username, avatar_url: avatar_url ?? "", at: achievement.unlocked_at, hardcore: false }];
      return [...others, ...mine].sort((a, b) => b.at - a.at).slice(0, 12);
    },
    "achievement.comments": async ({ id, offset = 0 }): Promise<Comments> => {
      await this.#wait(this.delay * 2);
      this.#community();
      const { achievement } = this.#achievement(id);
      return this.#comments(id, [0, 3, 47, 12, 1, 26][achievement.id % 6]!, offset);
    },
    "ra.comments": async ({ game_id, offset = 0 }): Promise<Comments> => {
      await this.#wait(this.delay * 2);
      this.#community();
      this.#raSet(game_id);
      return this.#comments(game_id, [2, 38, 0, 24][game_id % 4]!, offset);
    },
    "ra.masters": async ({ game_id }): Promise<Master[]> => {
      await this.#wait(this.delay * 2);
      this.#community();
      this.#raSet(game_id);
      return Array.from({ length: game_id % 3 === 0 ? 0 : 10 }, (_, i) => {
        const user = PLAYERS[(pick(game_id, 17) + i) % PLAYERS.length]!;
        return { user, avatar_url: this.#avatar(user), at: Date.now() - (i * i + 1) * 0.9 * DAY };
      });
    },
    "achievement.week": (): Week => {
      this.#withKey();
      const seed = ELSEWHERE[3]!;
      const set = this.#raSet(raId(seed.name));
      const monday = new Date();
      monday.setUTCHours(0, 0, 0, 0);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      return { achievement: set.achievements[9]!, ra: set.ra, console_name: seed.console.name, starts_at: monday.getTime() };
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
      if (this.account.web_api) return set;
      // What the token alone does not tell.
      return {
        ...set, players: null, median_beat: null, median_complete: null,
        achievements: set.achievements.map((a) => ({ ...a, unlocked_at: null, unlocks: null })),
      };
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
      this.settings = merge(this.settings, patch);
      this.emit({ event: "settings.changed", data: this.settings });
      return this.settings;
    },
    "overlay.preview": () => null,
    "overlay.preview_challenge": () => null,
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
      unlocked: set?.unlocked ?? 0, total: set?.achievements.length ?? 0, challenges: [], started_at: Date.now() - 42 * 60_000,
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

  #has(unlocked: number): number {
    return this.scene === "newcomer" ? 0 : unlocked;
  }

  #robin(): Account {
    return {
      username: "robin", display_name: "robin", avatar_url: this.#avatar("robin"), points: this.#has(1240), softcore_points: this.#has(3865),
      web_api: this.scene !== "nokey",
    };
  }

  #avatar(user: string): string {
    return badgeUris(BADGES[user === "robin" ? 21 : pick(raId(user), BADGES.length)]!)[0];
  }

  #withKey(): Account {
    if (!this.account) throw new ApiError("not_logged_in", "log in to RetroAchievements first");
    if (!this.account.web_api) throw new ApiError("no_web_key", "this needs a web API key");
    if (this.scene === "offline") throw new ApiError("network", "timed out");
    return this.account;
  }

  #raSet(gameId: number): AchievementSet {
    const set = this.elsewhere.get(gameId) ?? [...this.sets.values()].find((s) => s.ra.game_id === gameId);
    if (!set) throw new ApiError("not_found", "RetroAchievements does not know this game");
    return set;
  }

  #achievement(id: number): { set: AchievementSet; achievement: Achievement } {
    for (const set of [...this.sets.values(), ...this.elsewhere.values()]) {
      const achievement = set.achievements.find((a) => a.id === id);
      if (achievement) return { set, achievement };
    }
    throw new ApiError("not_found", "RetroAchievements does not know this achievement");
  }

  #profileGames(): ProfileGame[] {
    const row = (set: AchievementSet, console: Console, award: Award | null): ProfileGame => {
      const last = Math.max(0, ...set.achievements.map((a) => a.unlocked_at ?? 0));
      const total = set.achievements.length;
      const kind = award ?? (set.unlocked === total ? "completed" : null);
      return {
        ra: set.ra, console, total, unlocked: set.unlocked, unlocked_hardcore: kind === "mastered" ? total : 0,
        last_unlock_at: last || null, award: kind, award_at: kind ? last : null,
      };
    };
    return [
      ...this.games.flatMap((g) => {
        const set = this.sets.get(g.id);
        return set && g.console ? [row(set, g.console, null)] : [];
      }),
      ...ELSEWHERE.map(({ name, console, award }) => row(this.elsewhere.get(raId(name))!, console, award ?? null)),
    ].filter((g) => g.unlocked > 0).sort((a, b) => (b.last_unlock_at ?? 0) - (a.last_unlock_at ?? 0));
  }

  #spanish(): boolean {
    const { language } = this.settings;
    return language === "es" || (language === "system" && navigator.language.startsWith("es"));
  }

  /** Mostly what everybody gets first, plus a couple of things hardly anybody has. */
  #makeSet(name: string, total: number, unlocked: number, daysAgo = 2): AchievementSet {
    const lang = this.#spanish() ? "es" : "en";
    const seed = raId(name);
    const ra: RaGame = { game_id: seed, title: name, icon_url: badgeUris(BADGES[pick(seed, BADGES.length)]!)[0] };
    const players = 1800 + pick(seed, 9000) * 7;
    const achievements = Array.from({ length: total }, (_, i): Achievement => {
      const badge = BADGES[(i + seed) % BADGES.length]!;
      const [colour, grey] = badgeUris(badge);
      const done = i < unlocked;
      // Every seventh one trades places with its opposite, so that early ones can be rare.
      const difficulty = (i % 7 === 4 ? total - 1 - i : (total - 1 - i) % 7 === 4 ? total - 1 - i : i) / (total - 1);
      const unlocks = Math.max(3, Math.round(players * 0.94 * Math.exp(-5.4 * difficulty)));
      return {
        id: seed * 100 + i, ...badge[lang], points: badge.points, badge_url: colour, badge_locked_url: grey, unlocked: done,
        // Three or so an evening, a few evenings apart.
        unlocked_at: done ? Date.now() - (daysAgo + Math.floor((unlocked - 1 - i) / 3) * 3.6) * DAY - ((unlocked - 1 - i) % 3) * 0.7 * HOUR_MS : null,
        rarity: Math.round((unlocks / players) * 10_000) / 100, unlocks,
        type: i === total - 1 ? "win" : i % 5 === 1 ? "progression" : i % 11 === 6 ? "missable" : null,
      };
    });
    const sum = (list: Achievement[]) => list.reduce((points, a) => points + a.points, 0);
    return {
      ra, boxart_url: null, title_url: null, screenshot_url: null, achievements, total_points: sum(achievements), earned_points: sum(achievements.filter((a) => a.unlocked)), unlocked,
      players, median_beat: (6 + pick(seed, 20)) * HOUR, median_complete: (28 + pick(seed, 45)) * HOUR,
    };
  }

  #game(seed: Seed, index: number): Game {
    const id = slug(seed.name);
    const rom = seed.rom === undefined ? "matched" : seed.rom;
    const set = seed.set ? this.#makeSet(seed.name, seed.set[0], this.#has(seed.set[1]), (index + 1) * 2.3) : null;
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

export function startFromUrl(search: string): Route {
  const query = new URLSearchParams(search);
  const title = query.get("title") ?? "Pocket Cartographer";
  switch (query.get("page")) {
    case "game": return { page: "game", id: query.get("id") ?? "lantern-of-ossel" };
    case "ra": return { page: "ra", game_id: raId(title), title };
    case "profile": return { page: "profile" };
    case "integrations": return { page: "integrations" };
    case "settings": return { page: "settings", section: (query.get("section") ?? "account") as Section };
    default: return { page: "library" };
  }
}
