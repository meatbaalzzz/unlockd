import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, Client } from "../src/client/client";
import { MockTransport, type MockOptions } from "../src/client/mock";
import type { Game } from "../src/client/types";
import { App, type Memory } from "../src/state/app";
import { matchesFilter, needOf, searchGames, shelfOrder } from "../src/state/need";
import { createStore } from "../src/state/store";

function memory(content: Record<string, string> = {}): Memory & { content: Record<string, string> } {
  return { content, getItem: (key) => content[key] ?? null, setItem: (key, value) => void (content[key] = value) };
}

async function started(options: MockOptions = {}, kept: Memory | null = null) {
  const mock = new MockTransport(options);
  const app = new App(new Client(mock), kept);
  await app.start();
  await vi.waitFor(() => expect(app.store.get().ready || app.store.get().failed).toBeTruthy());
  return { mock, app, state: () => app.store.get(), asked: (method: string) => mock.calls.filter((c) => c.method === method) };
}

const idle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("createStore", () => {
  it("wakes listeners only for real changes", () => {
    const store = createStore({ a: 1, b: 2 });
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.set({ a: 1 });
    expect(listener).not.toHaveBeenCalled();
    store.set((s) => ({ a: s.a + 1 }));
    expect(store.get()).toEqual({ a: 2, b: 2 });
    stop();
    store.set({ b: 0 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("loading", () => {
  it("reads everything once the daemon is up", async () => {
    const { state } = await started();
    expect(state()).toMatchObject({ connection: { state: "up" }, version: "0.1.0", server: "online", failed: null });
    expect(state().games).toHaveLength(12);
    expect(state().account?.username).toBe("robin");
  });

  it("does not ask a daemon that is not there", async () => {
    const mock = new MockTransport({ scene: "stopped" });
    const app = new App(new Client(mock));
    await app.start();
    await idle();
    expect(mock.calls).toEqual([]);
    expect(app.store.get()).toMatchObject({ ready: false, connection: { state: "stopped" } });
    app.retry();
    await vi.waitFor(() => expect(app.store.get().ready).toBe(true), 2000);
  });

  it("believes the news over an answer that arrives later", async () => {
    const mock = new MockTransport();
    const connect = mock.connect.bind(mock);
    mock.connect = async (listener) => {
      listener.connection(await connect(listener));
      return { state: "starting" };
    };
    const app = new App(new Client(mock));
    await app.start();
    expect(app.store.get().connection.state).toBe("up");
  });

  it("keeps the shelf but forgets the sessions when the daemon goes", async () => {
    const { mock, state } = await started({ scene: "live" });
    expect(state().sessions).toHaveLength(1);
    mock.stop();
    expect(state().connection.state).toBe("stopped");
    expect(state().sessions).toEqual([]);
    expect(state().games).toHaveLength(12);
  });

  it("explains a first load that fails", async () => {
    const { state } = await started({ scene: "failing" });
    expect(state()).toMatchObject({ ready: false, failed: { code: "io" } });
  });
});

describe("progress", () => {
  it("is fetched one game at a time, only for ports that work, and remembered", async () => {
    const kept = memory();
    const { asked, state } = await started({}, kept);
    await vi.waitFor(() => expect(asked("game.achievements")).toHaveLength(5));
    await idle();
    expect(asked("game.achievements")).toHaveLength(5);
    const known = Object.values(state().progress);
    expect(known).toContainEqual(expect.objectContaining({ unlocked: 17, total: 29 }));

    const again = await started({}, kept);
    await idle();
    expect(again.asked("game.achievements")).toEqual([]);
    expect(Object.keys(again.state().progress)).toHaveLength(5);
  });

  it("is not asked for without an account or a server", async () => {
    for (const scene of ["loggedout", "offline"] as const) {
      const { asked } = await started({ scene });
      await idle();
      expect(asked("game.achievements")).toEqual([]);
    }
  });

  it("survives a broken memory", async () => {
    const { state } = await started({ scene: "offline" }, memory({ "unlockd.progress": "{oops", "unlockd.look": "null" }));
    expect(state().progress).toEqual({});
  });

  it("belongs to one account", async () => {
    const { app, state } = await started();
    await app.loadSet("lantern-of-ossel");
    await app.logout();
    expect(state().account).toBeNull();
    expect(state().sets).toEqual({});
    expect(state().progress).toEqual({});
  });
});

describe("a session", () => {
  it("counts unlocks as they come", async () => {
    const { mock, state, app } = await started({ scene: "live" });
    await vi.waitFor(() => expect(state().sets["lantern-of-ossel"]?.state).toBe("ready"));
    await app.loadSet("lantern-of-ossel");
    const before = state().sets["lantern-of-ossel"]!.value!;
    const unlocked = mock.unlock()!;
    const after = state().sets["lantern-of-ossel"]!.value!;
    expect(after.unlocked).toBe(before.unlocked + 1);
    expect(after.earned_points).toBe(before.earned_points + unlocked.points);
    expect(after.achievements.find((a) => a.id === unlocked.id)?.unlocked).toBe(true);
    expect(state().lastUnlock).toMatchObject({ gameId: "lantern-of-ossel", achievement: { id: unlocked.id } });
    expect(state().progress[after.ra.game_id]).toMatchObject({ unlocked: 18, total: 29 });
    expect(state().sessions[0]).toMatchObject({ unlocked: 18 });
    mock.end();
    expect(state().sessions).toEqual([]);
  });

  it("puts the newest first and updates in place", async () => {
    const { mock, state } = await started();
    const first = mock.play("lantern-of-ossel");
    const second = mock.play("moth-kingdom");
    mock.emit({ event: "session.updated", data: { ...second, started_at: first.started_at + 1, frames: 7 } });
    expect(state().sessions.map((s) => s.id)).toEqual([second.id, first.id]);
    expect(state().sessions[0]?.frames).toBe(7);
  });
});

describe("sets", () => {
  it("shows the old one while it asks, and when asking fails", async () => {
    const { mock, app, state } = await started();
    await app.loadSet("tidebreaker-3");
    const value = state().sets["tidebreaker-3"]!.value;
    mock.account = null;
    const work = app.loadSet("tidebreaker-3");
    expect(state().sets["tidebreaker-3"]).toEqual({ state: "loading", value });
    expect(app.loadSet("tidebreaker-3")).toBe(work);
    await work;
    expect(state().sets["tidebreaker-3"]).toMatchObject({ state: "error", value, error: { code: "not_logged_in" } });
  });
});

describe("answers that come late", () => {
  /** Holds the next answer of a method until it is let go, or made to fail. */
  function hold(mock: MockTransport, method: string) {
    const call = mock.call.bind(mock);
    let release = (_failure?: ApiError) => {};
    mock.call = async (name, params) => {
      if (name !== method) return call(name, params);
      mock.call = call;
      const answer = JSON.parse(JSON.stringify(await call(name, params))) as unknown;
      const failure = await new Promise<ApiError | undefined>((resolve) => (release = resolve));
      if (failure) throw failure;
      return answer;
    };
    return (failure?: ApiError) => release(failure);
  }
  const id = "lantern-of-ossel";

  it("do not lock again what was unlocked meanwhile", async () => {
    const { mock, app, state } = await started();
    app.store.set({ sets: {} });
    const release = hold(mock, "game.achievements");
    const work = app.loadSet(id);
    await idle();
    mock.play(id);
    const one = mock.unlock()!;
    release();
    await work;
    const { value } = state().sets[id]!;
    expect(value!.achievements.find((a) => a.id === one.id)!.unlocked).toBe(true);
    expect(value!.unlocked).toBe(value!.achievements.filter((a) => a.unlocked).length);
    expect(state().progress[value!.ra.game_id]!.unlocked).toBe(value!.unlocked);
  });

  it("nor when they are a failure", async () => {
    const { mock, app, state } = await started();
    await app.loadSet(id);
    const release = hold(mock, "game.achievements");
    const work = app.loadSet(id);
    await idle();
    mock.play(id);
    const one = mock.unlock()!;
    release(new ApiError("network", "timed out"));
    await work;
    expect(state().sets[id]).toMatchObject({ state: "error" });
    expect(state().sets[id]!.value!.achievements.find((a) => a.id === one.id)!.unlocked).toBe(true);
  });
});

describe("the account", () => {
  it("takes its profile with it when it changed while the daemon was away", async () => {
    const { mock, app, state, asked } = await started();
    await app.loadProfile();
    const id = "lantern-of-ossel";
    await app.loadSet(id);
    const before = asked("game.achievements").filter((c) => (c.params as { id: string }).id === id).length;
    mock.stop();
    mock.account = { ...mock.account!, username: "somebody", display_name: "Somebody" };
    app.retry();
    await vi.waitFor(() => expect(state().account?.username).toBe("somebody"), 2000);
    expect(state().profile).toBeNull();
    await app.loadSet(id);
    expect(asked("game.achievements").filter((c) => (c.params as { id: string }).id === id).length).toBeGreaterThan(before);
  });

  it("starts over with another key, which may be the one that works", async () => {
    const { app, state } = await started();
    app.store.set({ profile: { state: "error", value: null, error: new ApiError("auth_failed", "no") } });
    const { round } = state();
    await app.setWebKey("a-good-one");
    expect(state().profile).toBeNull();
    expect(state().round).toBeGreaterThan(round);
  });
});

describe("settings", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  async function ready() {
    const mock = new MockTransport({ scene: "empty" });
    const app = new App(new Client(mock), memory());
    await app.start();
    await vi.advanceTimersByTimeAsync(1);
    const sent = () => mock.calls.filter((c) => c.method === "settings.set").map((c) => c.params);
    return { mock, app, sent, overlay: () => app.store.get().settings!.overlay };
  }

  it("apply at once and travel together", async () => {
    const { app, mock, sent, overlay } = await ready();
    for (const opacity of [0.9, 0.7, 0.5]) app.change({ overlay: { opacity } });
    app.change({ overlay: { challenges: { detail: "full" } } });
    app.change({ language: "es", overlay: { theme: "dmg", challenges: { scale: 1.2 } } });
    expect(overlay()).toMatchObject({ opacity: 0.5, theme: "dmg", position: "top-right", challenges: { detail: "full", scale: 1.2, enabled: true } });
    expect(sent()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent()).toEqual([{ language: "es", overlay: { opacity: 0.5, theme: "dmg", challenges: { detail: "full", scale: 1.2 } } }]);
    expect(mock.settings.overlay.theme).toBe("dmg");
  });

  it("go back when the daemon refuses", async () => {
    const { app, mock, overlay } = await ready();
    const failed = vi.fn();
    app.onSettingsError = failed;
    const call = vi.spyOn(mock, "call").mockRejectedValueOnce({ code: "io", message: "disk full" });
    app.change({ overlay: { theme: "arcade" } });
    expect(overlay().theme).toBe("arcade");
    await vi.advanceTimersByTimeAsync(200);
    expect(call).toHaveBeenCalledTimes(1);
    expect(overlay().theme).toBe("unlockd");
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ code: "io" }));
  });

  it("keep what is on its way when someone else changes another one", async () => {
    const { app, mock, overlay } = await ready();
    app.change({ overlay: { scale: 1.5 } });
    mock.emit({ event: "settings.changed", data: { ...mock.settings, overlay: { ...mock.settings.overlay, position: "bottom-left", scale: 1 } } });
    expect(overlay()).toMatchObject({ scale: 1.5, position: "bottom-left" });
  });
});

describe("the library", () => {
  const { games } = new MockTransport();
  const game = (name: string) => games.find((g) => g.name === name)!;

  it("says the one thing that matters under each cover", () => {
    const need = (name: string, change: Partial<Game> = {}) => needOf({ ...game(name), ...change }, {});
    expect(need("Lantern of Ossel")).toEqual({ kind: "ready" });
    expect(need("Lantern of Ossel", { support: "live" })).toEqual({ kind: "live" });
    expect(need("Paper Comet")).toMatchObject({ key: "need.rom", fixable: true });
    expect(need("Paper Comet", { rom: { path: "/a", hash: null, status: "missing" } })).toMatchObject({ key: "need.missing" });
    // A ROM would not help a port that cannot be read.
    expect(need("Gravel Saints")).toMatchObject({ key: "need.waiting", fixable: false });
    expect(need("Under a Velvet Sun")).toMatchObject({ key: "need.unsupported", vars: { console: "Wii U" } });
    expect(need("Quarry Quest")).toMatchObject({ key: "need.unknown" });
    const { game_id } = game("Moth Kingdom").ra!;
    expect(needOf(game("Moth Kingdom"), { [game_id]: { unlocked: 1, total: 2, at: 0 } })).toMatchObject({ kind: "progress" });
  });

  it("filters by what is left to do", () => {
    expect(matchesFilter({ kind: "ready" }, "ready")).toBe(true);
    expect(matchesFilter({ kind: "ready" }, "attention")).toBe(false);
    expect(matchesFilter({ kind: "needs", key: "need.rom", fixable: true }, "attention")).toBe(true);
  });

  it("finds by name, console or project, without accents", () => {
    const names = (query: string) => searchGames([...games, { ...game("Starling"), name: "Último Tren" }], query).map((g) => g.name);
    expect(names("ultimo")).toEqual(["Último Tren"]);
    expect(names("nintendo 64 copper")).toEqual(["Copper Canyon Rally"]);
    expect(names("nothing like it")).toEqual([]);
    expect(names("  ")).toHaveLength(13);
  });

  it("orders by what you are playing, then what you played last, then by name", () => {
    const list = [
      { ...game("Starling"), last_played: null }, { ...game("Moth Kingdom"), last_played: 5 },
      { ...game("Hollow Harbor"), last_played: null }, { ...game("Paper Comet"), last_played: 1, support: "live" as const },
    ];
    expect(shelfOrder(list).map((g) => g.name)).toEqual(["Paper Comet", "Moth Kingdom", "Hollow Harbor", "Starling"]);
  });
});
