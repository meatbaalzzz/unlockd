import { ApiError, type Client } from "../client/client";
import { join, merge } from "../client/patch";
import type {
  Account, Achievement, AchievementDetail, AchievementSet, Autostart, Comments, Connection, DaemonEvent, Game, Master, NewGame, RecentUnlock,
  Pictures, Profile, ProfileGame, QuiverScan, ServerState, Session, Settings, SettingsPatch, Unlocks, Week,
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

type ById<T> = Readonly<Record<number, Loaded<T>>>;

/** What needs a web API key. Null until somebody asks for it; `value` survives a failure. */
export interface WebState {
  profile: Loaded<Profile> | null;
  /** Every game of the account, the latest unlock first. */
  profileGames: Loaded<ProfileGame[]> | null;
  /** Newest first. `moreUnlocks` adds older ones at the end. */
  unlocks: Loaded<Unlocks> | null;
  /** Ready with null when there is no achievement of the week. */
  week: Loaded<Week | null> | null;
  /** By achievement id. */
  details: ById<AchievementDetail>;
  /** By achievement id. `moreComments` adds older ones at the end. */
  comments: ById<Comments>;
  /** By achievement id: who got it last. Like the comments, only while `community` is on. */
  recent: ById<RecentUnlock[]>;
  /** By RetroAchievements game id, under the same condition. */
  gameComments: ById<Comments>;
  masters: ById<Master[]>;
  /** By RetroAchievements game id: games that may not be on the shelf. */
  raSets: ById<AchievementSet>;
}

const NOTHING_YET: WebState = { profile: null, profileGames: null, unlocks: null, week: null, details: {}, comments: {}, recent: {}, gameComments: {}, masters: {}, raSets: {} };

export interface AppState extends WebState {
  connection: Connection;
  /** False until the first complete answer from the daemon. */
  ready: boolean;
  /** The daemon answers, but the first load failed. */
  failed: ApiError | null;
  version: string;
  account: Account | null;
  server: ServerState;
  warnings: string[];
  /** Other people's comments and unlocks may be shown. */
  community: boolean;
  /** This system can turn a game down while a sound plays. */
  canDuck: boolean;
  sessions: Session[];
  games: Game[] | null;
  /** What the daemon has, with the changes that are on their way to it. */
  settings: Settings | null;
  /** Language and colours of the last run, so that opening does not flash another look. */
  look: Pick<Settings, "language" | "appearance">;
  /** Whether you left the rail folded. Kept between runs. */
  folded: boolean;
  /** Whether you left the options of the notifications out. Kept between runs. */
  options: boolean;
  /** By game id. */
  sets: Readonly<Record<string, Loaded<AchievementSet>>>;
  /** By RetroAchievements game id. Kept between runs. */
  progress: Readonly<Record<number, Progress>>;
  /** By RetroAchievements game id, of games whose set was read. Kept between runs. */
  pictures: Readonly<Record<number, Pictures>>;
  autostart: Autostart | null;
  /** Goes up when what a page asked for may be gone or have failed for a reason that is over: ask again. */
  round: number;
  /** The latest unlock of this run, for the one animation it deserves. */
  lastUnlock: { achievement: Achievement; gameId: string | null } | null;
}

/** Where progress is remembered. The browser's `localStorage`, or anything like it. */
export type Memory = Pick<Storage, "getItem" | "setItem">;

const PROGRESS_KEY = "unlockd.progress";
const PICTURES_KEY = "unlockd.pictures";
const LOOK_KEY = "unlockd.look";
const RAIL_KEY = "unlockd.rail";
const OPTIONS_KEY = "unlockd.options";
const DAY = 86_400_000;
/** How long an answer of the web API is good without asking again. */
const KEEP = 5 * 60_000;
/** RetroAchievements needs a moment to count an unlock. Several in a row are asked about once. */
const SETTLE = 1500;

const newestFirst = (sessions: Session[]) => [...sessions].sort((a, b) => b.started_at - a.started_at);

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
  #readAt = new Map<string, number>();
  /** Whose answers these are. An older number belongs to another account or key, and is dropped. */
  #owner = { sets: 0, web: 0 };
  #settling: ReturnType<typeof setTimeout> | undefined;
  /** The unlocks of this run. An answer asked for before one of them does not know it. */
  #heard: { achievement: Achievement; game: string | null; ra: number | null }[] = [];
  /** Achievement id to game id. */
  #unsettled = new Map<number, number | null>();
  #loads = 0;

  constructor(client: Client, memory: Memory | null = null) {
    this.client = client;
    this.#memory = memory;
    this.store = createStore<AppState>({
      connection: { state: "starting" }, ready: false, failed: null, version: "", account: null, server: "unknown",
      warnings: [], community: false, canDuck: false, sessions: [], games: null, settings: null, sets: {}, progress: this.#read(PROGRESS_KEY) as Record<number, Progress>,
      pictures: this.#read(PICTURES_KEY) as Record<number, Pictures>, autostart: null,
      ...NOTHING_YET, round: 0, lastUnlock: null, look: { language: "system", appearance: "graphite", ...this.#read(LOOK_KEY) },
      folded: (this.#read(RAIL_KEY) as { folded?: unknown }).folded === true,
      options: (this.#read(OPTIONS_KEY) as { open?: unknown }).open !== false,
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
      const news: Partial<AppState> = {
        ready: true, version: status.version, server: status.server,
        warnings: status.warnings ?? [], community: status.community ?? false, canDuck: status.can_duck ?? false, sessions: newestFirst(status.sessions), games,
      };
      // It may have changed hands while nobody was listening. The first answer changes nothing.
      if (this.store.get().ready) this.#account(status.account, false, news);
      else this.store.set({ ...news, account: status.account });
      this.store.set((s) => ({ round: s.round + 1 }));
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
        this.#heard.push({ achievement: data.achievement, game: gameId, ra: data.game?.ra?.game_id ?? null });
        const loaded = gameId ? this.store.get().sets[gameId] : undefined;
        if (gameId && loaded?.value) this.#set(gameId, { ...loaded, value: unlockIn(loaded.value, data.achievement) });
        const raId = data.game?.ra?.game_id;
        const away = raId ? this.store.get().raSets[raId] : undefined;
        if (raId && away?.value) this.#web("raSets", raId, { ...away, value: unlockIn(away.value, data.achievement) });
        this.store.set({ lastUnlock: { achievement: data.achievement, gameId } });
        this.#afterUnlock(data.achievement.id, data.game?.ra?.game_id ?? null);
        break;
      }
      case "settings.changed":
        this.#confirm(data);
        break;
      case "library.changed":
        this.store.set({ games: data });
        void this.#fetchProgress();
        break;
      case "account.changed":
        this.#account(data);
        break;
      case "server.changed":
        this.store.set({ server: data });
        if (data === "online") void this.#fetchProgress();
        break;
      case "overlay.toast":
      case "overlay.challenges":
        break;
    }
  }

  /** Whose the answers are from now on. What belonged to another account, or came with another key, goes. */
  #account(account: Account | null, newKey = false, news: Partial<AppState> = {}): void {
    const before = this.store.get().account;
    const other = before?.username !== account?.username;
    const web = other || newKey || before?.web_api !== account?.web_api;
    if (web) this.#disown("web");
    if (other) {
      this.#disown("sets");
      this.#heard = [];
    }
    this.store.set((s) => ({
      ...news, account,
      ...(web ? { ...NOTHING_YET, round: s.round + 1 } : {}),
      // Someone else's progress, or none that we may read.
      ...(other ? { sets: {}, progress: {}, pictures: {} } : {}),
    }));
    if (!other) return;
    this.#write(PROGRESS_KEY, this.store.get().progress);
    this.#write(PICTURES_KEY, this.store.get().pictures);
    void this.#fetchProgress();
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

  fold = (folded: boolean): void => {
    if (folded === this.store.get().folded) return;
    this.store.set({ folded });
    this.#write(RAIL_KEY, { folded });
  };

  showOptions = (open: boolean): void => {
    this.store.set({ options: open });
    this.#write(OPTIONS_KEY, { open });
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

  /** Null forgets it. The daemon checks a key before it keeps it. */
  setWebKey = async (key: string | null): Promise<void> => {
    // One key may take the place of another that no longer worked, and the account looks the same.
    this.#account(await this.client.call("account.set_web_key", { key }), true);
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
      // Without a key it says nothing about them.
      if (loaded.value.boxart_url || loaded.value.title_url || loaded.value.screenshot_url) this.#picture(loaded.value);
    }
  }

  #picture({ ra, boxart_url, title_url, screenshot_url }: AchievementSet): void {
    const known = this.store.get().pictures[ra.game_id];
    if (known && known.boxart_url === boxart_url && known.title_url === title_url && known.screenshot_url === screenshot_url) return;
    this.store.set((s) => ({ pictures: { ...s.pictures, [ra.game_id]: { boxart_url, title_url, screenshot_url } } }));
    this.#write(PICTURES_KEY, this.store.get().pictures);
  }

  #disown(owner: "sets" | "web"): void {
    this.#owner[owner] += 1;
    for (const key of [...this.#fetching.keys(), ...this.#readAt.keys()]) {
      if (key.startsWith(owner)) {
        this.#fetching.delete(key);
        this.#readAt.delete(key);
      }
    }
  }

  /** Asks for one thing and shows the old one meanwhile. Two askers share one question. Never rejects. */
  #load<T>(
    owner: "sets" | "web", name: string, now: () => T | null, put: (loaded: Loaded<T>) => void, ask: () => Promise<T>,
  ): Promise<void> {
    const key = `${owner}.${name}`;
    const running = this.#fetching.get(key);
    if (running) return running;
    const mine = this.#owner[owner];
    const keep = (loaded: Loaded<T>) => {
      if (mine !== this.#owner[owner]) return;
      if (loaded.state === "ready") this.#readAt.set(key, Date.now());
      put(loaded);
    };
    keep({ state: "loading", value: now() } as Loaded<T>);
    const work = ask()
      .then(
        (answer) => keep({ state: "ready", value: answer }),
        (thrown: unknown) => keep({ state: "error", value: now(), error: ApiError.from(thrown) }),
      )
      .finally(() => {
        if (this.#fetching.get(key) === work) this.#fetching.delete(key);
      });
    this.#fetching.set(key, work);
    return work;
  }

  /** Asks for a set. An unlock can overtake the answer, which must not lock it again. */
  async #askSet(ask: () => Promise<AchievementSet>, mine: (unlock: { game: string | null; ra: number | null }) => boolean): Promise<AchievementSet> {
    const heard = this.#heard;
    const known = heard.length;
    const set = await ask();
    return heard.slice(known).filter(mine).reduce((now, { achievement }) => unlockIn(now, achievement), set);
  }

  /** Reads a game's set again, showing the old one meanwhile. Never rejects. */
  loadSet = (gameId: string): Promise<void> =>
    this.#load(
      "sets", gameId, () => this.store.get().sets[gameId]?.value ?? null, (loaded) => this.#set(gameId, loaded),
      () => this.#askSet(() => this.client.call("game.achievements", { id: gameId }), ({ game }) => game === gameId),
    );

  /**
   * The sets of the shelf where you have something, for whoever looks for your best. One at a time,
   * those not read in this run, and no more than a dozen: each question reaches RetroAchievements.
   */
  loadShelfSets = async (): Promise<void> => {
    const { games, progress } = this.store.get();
    const wanted = games?.filter((g) => g.ra && progress[g.ra.game_id]?.unlocked).slice(0, 12) ?? [];
    for (const { id } of wanted) {
      if (!this.store.get().sets[id]?.value) await this.loadSet(id);
      const loaded = this.store.get().sets[id];
      if (loaded?.state === "error" && loaded.error.code !== "not_found") return;
    }
  };

  // The web API --------------------------------------------------------------
  // `load…` asks when there is nothing recent, `fresh` in any case. None of them rejects: the
  // failure is in the state, next to the last good value.

  #web<T>(field: "details" | "comments" | "recent" | "gameComments" | "masters" | "raSets", id: number, loaded: Loaded<T>): void {
    this.store.set((s) => ({ [field]: { ...s[field], [id]: loaded } }) as Partial<AppState>);
  }

  #loadWeb<T>(
    name: string, now: () => Loaded<T> | null | undefined, put: (loaded: Loaded<T>) => void, ask: (fresh: { fresh?: true }) => Promise<T>, fresh: boolean,
  ): Promise<void> {
    const recent = Date.now() - (this.#readAt.get(`web.${name}`) ?? 0) < KEEP;
    if (!fresh && now()?.state === "ready" && recent) return Promise.resolve();
    // An answer on its way may be from before whatever made this one necessary.
    const running = fresh ? this.#fetching.get(`web.${name}`) : undefined;
    if (running) return running.then(() => this.#loadWeb(name, now, put, ask, true));
    return this.#load("web", name, () => now()?.value ?? null, put, () => ask(fresh ? { fresh } : {}));
  }

  loadProfile = (fresh = false): Promise<void> =>
    this.#loadWeb("profile", () => this.store.get().profile, (profile) => this.store.set({ profile }), (f) => this.client.call("profile.get", f), fresh);

  loadProfileGames = (fresh = false): Promise<void> =>
    this.#loadWeb(
      "games", () => this.store.get().profileGames, (profileGames) => this.store.set({ profileGames }), (f) => this.client.call("profile.games", f), fresh,
    );

  loadUnlocks = (fresh = false): Promise<void> =>
    this.#loadWeb("unlocks", () => this.store.get().unlocks, (unlocks) => this.store.set({ unlocks }), async (f) => {
      const newest = await this.client.call("profile.unlocks", f);
      const { next } = newest;
      // Somebody may be reading further down: the older pages stay.
      const older = next === null ? [] : this.store.get().unlocks?.value?.unlocks.filter((u) => u.at < next) ?? [];
      return older.length > 0 ? { unlocks: [...newest.unlocks, ...older], next: this.store.get().unlocks!.value!.next } : newest;
    }, fresh);

  loadWeek = (fresh = false): Promise<void> =>
    this.#loadWeb("week", () => this.store.get().week, (week) => this.store.set({ week }), (f) => this.client.call("achievement.week", f), fresh);

  loadRaSet = (gameId: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `set.${gameId}`, () => this.store.get().raSets[gameId], (loaded) => {
        this.#web("raSets", gameId, loaded);
        if (loaded.value) this.#picture(loaded.value);
      },
      (f) => this.#askSet(() => this.client.call("ra.set", { ...f, game_id: gameId }), ({ ra }) => ra === gameId), fresh,
    );

  loadDetail = (gameId: number, id: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `detail.${id}`, () => this.store.get().details[id], (loaded) => this.#web("details", id, loaded),
      (f) => this.client.call("achievement.detail", { ...f, id, game_id: gameId }), fresh,
    );

  loadRecent = (id: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `recent.${id}`, () => this.store.get().recent[id], (loaded) => this.#web("recent", id, loaded),
      (f) => this.client.call("achievement.recent", { ...f, id }), fresh,
    );

  loadComments = (id: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `comments.${id}`, () => this.store.get().comments[id], (loaded) => this.#web("comments", id, loaded),
      (f) => this.client.call("achievement.comments", { ...f, id }), fresh,
    );

  loadGameComments = (gameId: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `gameComments.${gameId}`, () => this.store.get().gameComments[gameId], (loaded) => this.#web("gameComments", gameId, loaded),
      (f) => this.client.call("ra.comments", { ...f, game_id: gameId }), fresh,
    );

  loadMasters = (gameId: number, fresh = false): Promise<void> =>
    this.#loadWeb(
      `masters.${gameId}`, () => this.store.get().masters[gameId], (loaded) => this.#web("masters", gameId, loaded),
      (f) => this.client.call("ra.masters", { ...f, game_id: gameId }), fresh,
    );

  moreGameComments = async (gameId: number): Promise<void> => {
    const now = this.store.get().gameComments[gameId]?.value;
    if (!now || now.next === null) return;
    const offset = now.next;
    await this.#load("web", `gameComments.${gameId}`, () => now, (loaded) => this.#web("gameComments", gameId, loaded), async () => {
      const older = await this.client.call("ra.comments", { game_id: gameId, offset });
      return { comments: [...now.comments, ...older.comments], total: older.total, next: older.next };
    });
  };

  moreUnlocks = async (): Promise<void> => {
    const now = this.store.get().unlocks?.value;
    if (!now || now.next === null) return;
    const before = now.next;
    await this.#load("web", "unlocks", () => now, (unlocks) => this.store.set({ unlocks }), async () => {
      const older = await this.client.call("profile.unlocks", { before });
      return { unlocks: [...now.unlocks, ...older.unlocks], next: older.next };
    });
  };

  moreComments = async (id: number): Promise<void> => {
    const now = this.store.get().comments[id]?.value;
    if (!now || now.next === null) return;
    const offset = now.next;
    await this.#load("web", `comments.${id}`, () => now, (loaded) => this.#web("comments", id, loaded), async () => {
      const older = await this.client.call("achievement.comments", { id, offset });
      return { comments: [...now.comments, ...older.comments], total: older.total, next: older.next };
    });
  };

  /** Reads again what somebody has looked at, once RetroAchievements has had time to count it. */
  #afterUnlock(id: number, gameId: number | null): void {
    clearTimeout(this.#settling);
    this.#unsettled.set(id, gameId);
    this.#settling = setTimeout(() => {
      const s = this.store.get();
      const ids = [...this.#unsettled];
      this.#unsettled.clear();
      if (!s.account?.web_api) return;
      if (s.profile) void this.loadProfile(true);
      if (s.profileGames) void this.loadProfileGames(true);
      if (s.unlocks) void this.loadUnlocks(true);
      for (const [one, game] of ids) {
        if (game !== null && s.details[one]) void this.loadDetail(game, one, true);
        if (s.recent[one]) void this.loadRecent(one, true);
      }
    }, SETTLE);
  }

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
