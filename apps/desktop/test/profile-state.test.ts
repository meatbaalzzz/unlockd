import { describe, expect, it, vi } from "vitest";
import { Client } from "../src/client/client";
import { MockTransport, type MockOptions } from "../src/client/mock";
import { App } from "../src/state/app";

async function started(options: MockOptions = {}) {
  const mock = new MockTransport(options);
  const app = new App(new Client(mock));
  await app.start();
  await vi.waitFor(() => expect(app.store.get().ready).toBe(true));
  return { mock, app, state: () => app.store.get(), asked: (method: string) => mock.calls.filter((c) => c.method === method).map((c) => c.params) };
}

describe("what the web API tells", () => {
  it("is asked once and kept, and asked again only on purpose", async () => {
    const { app, state, asked } = await started();
    expect(state().profile).toBeNull();
    const work = app.loadProfile();
    expect(state().profile).toEqual({ state: "loading", value: null });
    await work;
    expect(state().profile).toMatchObject({ state: "ready", value: { username: "robin", rank: { position: 48_212 } } });
    await app.loadProfile();
    expect(asked("profile.get")).toEqual([{}]);
    await app.loadProfile(true);
    expect(asked("profile.get")).toEqual([{}, { fresh: true }]);
  });

  it("covers every tier, a finished game and one that is a step away", async () => {
    const { app, state } = await started();
    await Promise.all([app.loadProfileGames(), app.loadSet("lantern-of-ossel")]);
    const games = state().profileGames!.value!;
    const left = games.map((g) => g.total - g.unlocked);
    expect(left).toContain(0);
    expect(left).toContain(1);
    expect(games.some((g) => !state().games!.some((own) => own.ra?.game_id === g.ra.game_id))).toBe(true);
    const rarity = state().sets["lantern-of-ossel"]!.value!.achievements.map((a) => a.rarity!);
    for (const [from, to] of [[0, 1], [1, 5], [5, 20], [20, 50], [50, 100]] as const) {
      expect(rarity.some((r) => r >= from && r < to), `${from} to ${to}`).toBe(true);
    }
  });

  it("adds older unlocks at the end, without repeating any", async () => {
    const { app, state, asked } = await started();
    await app.loadUnlocks();
    const first = state().unlocks!.value!;
    expect(first.next).not.toBeNull();
    await app.moreUnlocks();
    const both = state().unlocks!.value!;
    expect(both.unlocks.length).toBeGreaterThan(first.unlocks.length);
    expect(both.unlocks.slice(0, first.unlocks.length)).toEqual(first.unlocks);
    expect(new Set(both.unlocks.map((u) => u.achievement.id)).size).toBe(both.unlocks.length);
    expect(asked("profile.unlocks")).toEqual([{}, { before: first.next }]);
    while (state().unlocks!.value!.next !== null) await app.moreUnlocks();
    const all = asked("profile.unlocks").length;
    await app.moreUnlocks();
    expect(asked("profile.unlocks")).toHaveLength(all);
  });

  it("gives the detail and the comments of an achievement, page by page", async () => {
    const { app, state } = await started();
    await app.loadSet("lantern-of-ossel");
    const long = state().sets["lantern-of-ossel"]!.value!.achievements.find((a) => a.id % 6 === 2)!;
    await Promise.all([app.loadDetail(state().games!.find((g) => g.id === "lantern-of-ossel")!.ra!.game_id, long.id), app.loadComments(long.id), app.loadRecent(long.id)]);
    expect(state().details[long.id]).toMatchObject({ state: "ready", value: { id: long.id, unlocks: long.unlocks } });
    expect(state().recent[long.id]!.value).toHaveLength(12);
    expect(state().comments[long.id]!.value).toMatchObject({ total: 47, next: 20 });
    await app.moreComments(long.id);
    await app.moreComments(long.id);
    expect(state().comments[long.id]!.value!.comments).toHaveLength(47);
    expect(state().comments[long.id]!.value!.next).toBeNull();
  });

  it("keeps other people out while the daemon says so, and still gives the detail", async () => {
    const { app, state } = await started({ scene: "private" });
    expect(state().community).toBe(false);
    await app.loadSet("lantern-of-ossel");
    const { ra, achievements: [one] } = state().sets["lantern-of-ossel"]!.value!;
    await Promise.all([app.loadDetail(ra.game_id, one!.id), app.loadComments(one!.id), app.loadRecent(one!.id)]);
    expect(state().details[one!.id]!.state).toBe("ready");
    expect(state().comments[one!.id]).toMatchObject({ state: "error", value: null, error: { code: "unsupported" } });
    expect(state().recent[one!.id]).toMatchObject({ state: "error", value: null, error: { code: "unsupported" } });
  });

  it("gives what others say about a game and who mastered it last", async () => {
    const { app, state } = await started();
    const game = state().games!.find((g) => g.id === "lantern-of-ossel")!.ra!.game_id;
    await Promise.all([app.loadGameComments(game), app.loadMasters(game)]);
    expect(state().gameComments[game]!.value).toMatchObject({ total: 38, next: 20 });
    await app.moreGameComments(game);
    expect(state().gameComments[game]!.value!.comments).toHaveLength(38);
    expect(state().masters[game]!.value).toHaveLength(10);
  });

  it("reads the set of a game that is not on the shelf", async () => {
    const { app, state } = await started();
    await app.loadProfileGames();
    const away = state().profileGames!.value!.find((g) => g.ra.title === "Pocket Cartographer")!;
    await app.loadRaSet(away.ra.game_id);
    expect(state().raSets[away.ra.game_id]).toMatchObject({ state: "ready", value: { unlocked: 13 } });
    await app.loadWeek();
    expect(state().week).toMatchObject({ state: "ready", value: { console_name: "Mega Drive" } });
  });

  it("keeps what it had when asking again fails", async () => {
    const { app, state, mock } = await started();
    await app.loadProfile();
    const { value } = state().profile!;
    vi.spyOn(mock, "call").mockRejectedValueOnce({ code: "network", message: "timed out" });
    await app.loadProfile(true);
    expect(state().profile).toMatchObject({ state: "error", value, error: { code: "network" } });
    // A failure is worth another try without having to insist.
    await app.loadProfile();
    expect(state().profile).toMatchObject({ state: "ready" });
  });

  it("says that a key is missing, and forgets the refusal once there is one", async () => {
    const { app, state } = await started({ scene: "nokey" });
    await app.loadProfile();
    expect(state().profile).toMatchObject({ state: "error", error: { code: "no_web_key" } });
    await expect(app.setWebKey("wrong")).rejects.toMatchObject({ code: "auth_failed" });
    expect(state().account?.web_api).toBe(false);
    await app.setWebKey("a-good-one");
    expect(state().account?.web_api).toBe(true);
    expect(state().profile).toBeNull();
    await app.loadProfile();
    expect(state().profile).toMatchObject({ state: "ready" });
    await app.setWebKey(null);
    expect(state()).toMatchObject({ account: { username: "robin", web_api: false }, profile: null });
  });

  it("belongs to one account, even when the answer arrives late", async () => {
    const { app, state } = await started({ delay: 10 });
    const late = app.loadProfile();
    await app.logout();
    await late;
    expect(state().profile).toBeNull();
  });

  it("is asked again after an unlock, but only what somebody has looked at", async () => {
    const { app, mock, state, asked } = await started({ scene: "live" });
    await vi.waitFor(() => expect(state().sets["lantern-of-ossel"]?.state).toBe("ready"));
    await Promise.all([app.loadProfileGames(), app.loadUnlocks()]);
    await app.moreUnlocks();
    const { length } = state().unlocks!.value!.unlocks;
    const unlocked = mock.unlock()!;
    await vi.waitFor(() => expect(state().unlocks!.value!.unlocks[0]!.achievement.id).toBe(unlocked.id), 4000);
    expect(state().profileGames!.value!.find((g) => g.ra.title === "Lantern of Ossel")!.unlocked).toBe(18);
    // The older page somebody had asked for is still there.
    expect(state().unlocks!.value!.unlocks).toHaveLength(length + 1);
    expect(asked("profile.games")).toEqual([{}, { fresh: true }]);
    expect(asked("profile.get")).toEqual([]);
  });
});
