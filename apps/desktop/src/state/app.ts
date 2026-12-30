import { ApiError, type Client } from "../client/client";
import type {
  Account, Achievement, AchievementSet, Autostart, Connection, DaemonEvent, Game, NewGame, QuiverScan, ServerState,
  Session, Settings, SettingsPatch,
} from "../client/types";
import { createStore, type Store } from "./store";

export interface Progress {
  unlocked: number;
  total: number;
  /** When it was read, to know what is worth asking again. */
  at: number;
}

export type Loaded<T> =
  | { state: "loading"; value: T | null }
  | { state: "ready"; value: T }
  | { state: "error"; value: T | null; error: ApiError };

export interface AppState {
  connection: Connection;
  /** False until the first complete answer from the daemon. */
  ready: boolean;
  /** The daemon answers, but the first load failed. */
  failed: ApiError | null;
  version: string;
  account: Account | null;
  server: ServerState;
  warnings: string[];
  sessions: Session[];
  games: Game[] | null;
  /** What the daemon has, with the changes that are on their way to it. */
  settings: Settings | null;
  /** Language and colours of the last run, so that opening does not flash another look. */
  look: Pick<Settings, "language" | "appearance">;
  /** By game id. */
  sets: Readonly<Record<string, Loaded<AchievementSet>>>;
  /** By RetroAchievements game id. Kept between runs. */
  progress: Readonly<Record<number, Progress>>;
  autostart: Autostart | null;
  /** The latest unlock of this run, for the one animation it deserves. */
  lastUnlock: { achievement: Achievement; gameId: string | null } | null;
}

/** Where progress is remembered. The browser's `localStorage`, or anything like it. */
export type Memory = Pick<Storage, "getItem" | "setItem">;

const PROGRESS_KEY = "unlockd.progress";
const LOOK_KEY = "unlockd.look";
const DAY = 86_400_000;

const newestFirst = (sessions: Session[]) => [...sessions].sort((a, b) => b.started_at - a.started_at);

function merge(settings: Settings, patch: SettingsPatch): Settings {
  return {
    ...settings,
    ...patch,
    overlay: { ...settings.overlay, ...patch.overlay },
    quiver: { ...settings.quiver, ...patch.quiver },
  };
}

function join(a: SettingsPatch | null, b: SettingsPatch): SettingsPatch {
  const next: SettingsPatch = { ...a, ...b };
  if (a?.overlay || b.overlay) next.overlay = { ...a?.overlay, ...b.overlay };
  if (a?.quiver || b.quiver) next.quiver = { ...a?.quiver, ...b.quiver };
  return next;
}

function unlockIn(set: AchievementSet, achievement: Achievement): AchievementSet {
  const before = set.achievements.find((a) => a.id === achievement.id);
  if (!before || before.unlocked) return set;
  return {
    ...set,
    achievements: set.achievements.map((a) => (a.id === achievement.id ? { ...a, ...achievement, unlocked: true } : a)),
    unlocked: set.unlocked + 1,
    earned_points: set.earned_points + before.points,
  };
}

/** Everything the screens know and can do. One per window. */
export class App {
  readonly store: Store<AppState>;
  readonly client: Client;
  readonly #memory: Memory | null;
  /** Settings as the daemon last confirmed them. */
  #confirmed: Settings | null = null;
  #unsent: SettingsPatch | null = null;
  #sending: SettingsPatch | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #fetching = new Map<string, Promise<void>>();
  #loads = 0;

  constructor(client: Client, memory: Memory | null = null) {
    this.client = client;
    this.#memory = memory;
    this.store = createStore<AppState>({
      connection: { state: "starting" }, ready: false, failed: null, version: "", account: null, server: "unknown",
      warnings: [], sessions: [], games: null, settings: null, sets: {}, progress: this.#read(PROGRESS_KEY) as Record<number, Progress>, autostart: null,
      lastUnlock: null, look: { language: "system", appearance: "graphite", ...this.#read(LOOK_KEY) },
    });
  }

  async start(): Promise<void> {
    // News can overtake the answer, which would then put an older state back.
    let news = false;
    const then = await this.client.transport.connect({
      connection: (connection) => {
        news = true;
        this.#connection(connection);
      },
      event: (event) => this.#event(event),
    });
    if (!news) this.#connection(then);
  }

  #connection(connection: Connection): void {
    const before = this.store.get().connection.state;
    this.store.set({ connection });
    if (connection.state === "up" && before !== "up") void this.load();
    else if (connection.state !== "up") this.store.set({ sessions: [] });
  }

  retry = (): void => {
    void this.client.transport.retry();
  };

  /** Reads everything. The native side has subscribed already, so events only refine it. */
  load = async (): Promise<void> => {
    const load = ++this.#loads;
    this.store.set({ failed: null });
    try {
      const [status, games, settings] = await Promise.all([
        this.client.call("daemon.status"),
        this.client.call("library.list"),
        this.client.call("settings.get"),
      ]);
      if (load !== this.#loads) return;
      this.#confirm(settings);
      this.store.set({
        ready: true, version: status.version, account: status.account, server: status.server,
        warnings: status.warnings ?? [], sessions: newestFirst(status.sessions), games,
      });
      void this.#fetchProgress();
      for (const session of status.sessions) this.#sessionSet(session);
    } catch (thrown) {
      if (load !== this.#loads) return;
      const failed = ApiError.from(thrown);
      // Losing the daemon meanwhile is a story the connection tells better.
      if (failed.code !== "daemon_down") this.store.set({ failed });
    }
  };

  #event({ event, data }: DaemonEvent): void {
    switch (event) {
      case "session.started":
      case "session.updated":
        this.store.set((s) => ({ sessions: newestFirst([...s.sessions.filter((x) => x.id !== data.id), data]) }));
        this.#sessionProgress(data);
        this.#sessionSet(data);
        break;
      case "session.ended":
        this.store.set((s) => ({ sessions: s.sessions.filter((x) => x.id !== data.id) }));
        this.#sessionProgress(data);
        break;
      case "achievement.unlocked": {
        const gameId = data.game?.id ?? null;
        const loaded = gameId ? this.store.get().sets[gameId] : undefined;
        if (gameId && loaded?.value) this.#set(gameId, { ...loaded, value: unlockIn(loaded.value, data.achievement) });
        this.store.set({ lastUnlock: { achievement: data.achievement, gameId } });
        break;
      }
      case "settings.changed":
        this.#confirm(data);
        break;
      case "library.changed":
        this.store.set({ games: data });
        void this.#fetchProgress();
        break;
      case "account.changed": {
        const before = this.store.get().account;
        this.store.set({ account: data });
        if (before?.username !== data?.username) {
          // Someone else's progress, or none that we may read.
          this.store.set({ sets: {}, progress: {} });
          this.#write(PROGRESS_KEY, this.store.get().progress);
          void this.#fetchProgress();
        }
        break;
      }
      case "server.changed":
        this.store.set({ server: data });
        if (data === "online") void this.#fetchProgress();
        break;
      case "overlay.toast":
        break;
    }
  }

  // Settings ---------------------------------------------------------------

  #confirm(settings: Settings): void {
    this.#confirmed = settings;
    const waiting = this.#sending || this.#unsent ? join(this.#sending, this.#unsent ?? {}) : null;
    const { language, appearance } = settings;
    this.store.set({ settings: waiting ? merge(settings, waiting) : settings });
    this.#write(LOOK_KEY, { language, appearance });
  }

  /** Applies at once and tells the daemon a moment later, so that sliders do not flood it. */
  change = (patch: SettingsPatch): void => {
    this.#unsent = join(this.#unsent, patch);
    if (this.#confirmed) this.#confirm(this.#confirmed);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), 150);
  };

  /** Sends what is waiting. Resolves when the daemon has it. */
  flush = async (): Promise<void> => {
    clearTimeout(this.#timer);
    if (this.#sending || !this.#unsent) return;
    this.#sending = this.#unsent;
    this.#unsent = null;
    try {
      const settings = await this.client.call("settings.set", this.#sending);
      this.#sending = null;
      this.#confirm(settings);
    } catch (thrown) {
      this.#sending = null;
      // Back to what the daemon has: showing a setting that is not real would be worse.
      if (this.#confirmed) this.#confirm(this.#confirmed);
      this.onSettingsError?.(ApiError.from(thrown));
    }
    if (this.#unsent) await this.flush();
  };

  onSettingsError: ((error: ApiError) => void) | null = null;

  loadAutostart = async (): Promise<void> => {
    this.store.set({ autostart: await this.client.call("autostart.get") });
  };

  setAutostart = async (enabled: boolean): Promise<void> => {
    this.store.set({ autostart: await this.client.call("autostart.set", { enabled }) });
  };

  // Account ----------------------------------------------------------------

  login = async (username: string, password: string): Promise<void> => {
    const account = await this.client.call("account.login", { username, password });
    this.#event({ event: "account.changed", data: account });
  };

  logout = async (): Promise<void> => {
    await this.client.call("account.logout");
    this.#event({ event: "account.changed", data: null });
  };

  // Library ----------------------------------------------------------------

  #replace(game: Game): void {
    this.store.set((s) => {
      const games = s.games ?? [];
      const known = games.some((g) => g.id === game.id);
      return { games: known ? games.map((g) => (g.id === game.id ? game : g)) : [...games, game] };
    });
  }

  add = async (game: NewGame): Promise<Game> => {
    const added = await this.client.call("library.add", game);
    this.#replace(added);
    void this.#fetchProgress();
    return added;
  };

  linkRom = async (id: string, path: string): Promise<Game> => {
    const game = await this.client.call("library.link_rom", { id, path });
    this.#replace(game);
    this.store.set((s) => ({ sets: Object.fromEntries(Object.entries(s.sets).filter(([key]) => key !== id)) }));
    return game;
  };

  unlink = async (id: string): Promise<void> => {
    await this.client.call("library.remove", { id });
    this.store.set((s) => ({ games: s.games?.filter((g) => g.id !== id) ?? null }));
  };

  launch = async (id: string): Promise<void> => {
    await this.client.call("library.launch", { id });
  };

  detectQuiver = (path?: string): Promise<QuiverScan> => this.client.call("quiver.detect", path ? { path } : {});

  importQuiver = async (ids: string[]): Promise<Game[]> => {
    const added = await this.client.call("quiver.import", { ids });
    for (const game of added) this.#replace(game);
    void this.#fetchProgress();
    return added;
  };

  // Achievements -----------------------------------------------------------

  #set(gameId: string, loaded: Loaded<AchievementSet>): void {
    this.store.set((s) => ({ sets: { ...s.sets, [gameId]: loaded } }));
    if (loaded.value) {
      this.#progress(loaded.value.ra.game_id, loaded.value.unlocked, loaded.value.achievements.length);
    }
  }

  /** Reads a game's set again, showing the old one meanwhile. Never rejects. */
  loadSet = (gameId: string): Promise<void> => {
    const running = this.#fetching.get(gameId);
    if (running) return running;
    const value = this.store.get().sets[gameId]?.value ?? null;
    this.#set(gameId, { state: "loading", value });
    const work = this.client
      .call("game.achievements", { id: gameId })
      .then(
        (set) => this.#set(gameId, { state: "ready", value: set }),
        (thrown: unknown) => this.#set(gameId, { state: "error", value, error: ApiError.from(thrown) }),
      )
      .finally(() => this.#fetching.delete(gameId));
    this.#fetching.set(gameId, work);
    return work;
  };

  #sessionSet({ state, game }: Session): void {
    if (state === "active" && game && !this.store.get().sets[game.id]) void this.loadSet(game.id);
  }

  #sessionProgress({ ra, unlocked, total }: Session): void {
    if (ra && total > 0) this.#progress(ra.game_id, unlocked, total);
  }

  #progress(gameId: number, unlocked: number, total: number): void {
    this.store.set((s) => ({ progress: { ...s.progress, [gameId]: { unlocked, total, at: Date.now() } } }));
    this.#write(PROGRESS_KEY, this.store.get().progress);
  }

  #read(key: string): object {
    try {
      const found: unknown = JSON.parse(this.#memory?.getItem(key) ?? "{}");
      return found && typeof found === "object" ? found : {};
    } catch {
      return {};
    }
  }

  #write(key: string, value: object): void {
    try {
      this.#memory?.setItem(key, JSON.stringify(value));
    } catch {
      // A full disk costs us a few numbers under the covers, nothing else.
    }
  }

  #gathering = false;

  /**
   * The library does not carry progress, so ask for the games whose numbers are missing or a
   * day old. One at a time: each question reaches RetroAchievements.
   */
  async #fetchProgress(): Promise<void> {
    if (this.#gathering) return;
    this.#gathering = true;
    const asked = new Set<string>();
    try {
      for (;;) {
        const { account, server, games, progress, connection } = this.store.get();
        if (!account || server === "offline" || connection.state !== "up") return;
        const next = games?.find((g) => {
          if (!g.ra || asked.has(g.id) || (g.support !== "ready" && g.support !== "live")) return false;
          const known = progress[g.ra.game_id];
          return !known || Date.now() - known.at > DAY;
        });
        if (!next) return;
        asked.add(next.id);
        await this.loadSet(next.id);
        const loaded = this.store.get().sets[next.id];
        if (loaded?.state === "error" && loaded.error.code !== "not_found") return;
      }
    } finally {
      this.#gathering = false;
    }
  }
}
