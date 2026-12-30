import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MockOptions } from "../src/client/mock";
import type { ProfileGame, ProfileUnlock, Unlocks } from "../src/client/types";
import { button, open } from "./open";

/** The profile page, from its entry in the rail. */
async function openProfile(options: MockOptions = {}, before?: (opened: Awaited<ReturnType<typeof open>>) => void) {
  const opened = await open(options);
  before?.(opened);
  await opened.user.click(await button("Profile"));
  return { ...opened, page: within(screen.getByRole("main")) };
}

const region = async (name: string) => within(await screen.findByRole("region", { name }));
/** Answers one method in another way. */
function answer(mock: Awaited<ReturnType<typeof open>>["mock"], method: string, reply: (params: unknown) => unknown) {
  const call = mock.call.bind(mock);
  mock.call = async (asked, params) => {
    if (asked !== method) return call(asked, params);
    mock.calls.push({ method: asked, params });
    return reply(params);
  };
}

describe("the profile", () => {
  it("opens from who you are in the rail, and says it", async () => {
    const { user } = await open();
    await user.click(await button("Account: robin"));
    expect(await screen.findByRole("heading", { level: 1, name: "robin" })).toBeTruthy();
    expect(await screen.findByText("One more room and then bed")).toBeTruthy();
    expect(screen.getByText("On RetroAchievements since April 2019")).toBeTruthy();
    expect(screen.getByText("1,240 hardcore points, ranked 48,212 of 121,904")).toBeTruthy();
    expect(document.title).toBe("Profile · Unlockd");
  });

  it("shows the rarest it knows, and says where they come from", async () => {
    const { page } = await openProfile();
    await page.findByText("The rarest of your 40 latest unlocks and of the games in your library.");
    await waitFor(async () => {
      const shares = (await region("Showcase")).getAllByRole("button").map((b) => Number(/([\d.]+)%/.exec(b.textContent!)![1]));
      expect(shares).toHaveLength(5);
      expect(shares).toEqual([...shares].sort((a, b) => a - b));
      expect(shares.every((n) => n < 1)).toBe(true);
    });
  });

  it("puts the set with least to go first, with what is missing in it", async () => {
    const { user, page } = await openProfile();
    const goals = await region("Closest to completion");
    expect(goals.getAllByText(/^\d+ to go$/).map((e) => e.textContent)).toEqual(["1 to go", "1 to go", "7 to go", "9 to go"]);
    const lead = goals.getByRole("heading", { level: 3 }).textContent!;
    await user.click(goals.getByRole("button", { name: "Go for it" }));
    expect(await screen.findByRole("heading", { level: 1, name: lead })).toBeTruthy();
    await user.click(await button("Back to Profile"));
    expect(await page.findByRole("heading", { level: 1, name: "robin" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: lead }));
  });

  it("lists every game, filters, sorts and opens each one where it lives", async () => {
    const { user, page } = await openProfile();
    const names = () => within(page.getByRole("tabpanel")).getAllByRole("listitem").map((li) => li.querySelector("strong")!.textContent);
    await waitFor(() => expect(names()).toHaveLength(12));
    await user.click(page.getByRole("radio", { name: "Completed 3" }));
    expect(new Set(names())).toEqual(new Set(["Copper Canyon Rally", "Ember and Oar", "Glass Pilot"]));
    expect(page.getByText("Completed in hardcore")).toBeTruthy();
    await user.selectOptions(page.getByRole("combobox", { name: "Order" }), "name");
    expect(names()).toEqual(["Copper Canyon Rally", "Ember and Oar", "Glass Pilot"]);

    // Not on the shelf: its page has no files.
    await user.click(page.getByRole("button", { name: /^Glass Pilot/ }));
    await screen.findByRole("heading", { level: 1, name: "Glass Pilot" });
    expect(screen.queryByRole("heading", { name: "Files" })).toBeNull();
    await user.click(await button("Back to Profile"));
    expect(names()).toEqual(["Copper Canyon Rally", "Ember and Oar", "Glass Pilot"]);
    await user.click(page.getByRole("button", { name: /^Copper Canyon Rally/ }));
    expect(await screen.findByRole("heading", { name: "Files" })).toBeTruthy();
  });

  it("draws a long list bit by bit", async () => {
    const { user, page } = await openProfile({}, ({ mock }) => {
      const many = Array.from({ length: 1200 }, (_, i): ProfileGame => ({
        ra: { game_id: i + 1, title: `Game ${i + 1}`, icon_url: null }, console: { id: 3, name: "SNES" }, total: 10, unlocked: 4,
        unlocked_hardcore: 0, last_unlock_at: 1e12 - i, award: null, award_at: null,
      }));
      answer(mock, "profile.games", () => many);
    });
    await page.findByRole("radio", { name: "All 1,200" });
    const rows = () => within(page.getByRole("tabpanel")).getAllByRole("listitem").length;
    const few = rows();
    expect(few).toBeLessThan(100);
    await user.click(page.getByRole("button", { name: "Show more" }));
    expect(rows()).toBeGreaterThan(few);
    expect(rows()).toBeLessThan(200);
  });

  it("tells the days, older ones on request, until the first", async () => {
    const { user, page, asked } = await openProfile();
    await user.click(await page.findByRole("tab", { name: "Timeline" }));
    const days = () => within(page.getByRole("tabpanel")).getAllByRole("region").length;
    await page.findByRole("button", { name: "Show older ones" });
    const before = days();
    for (let more = page.queryByRole("button", { name: "Show older ones" }); more; more = page.queryByRole("button", { name: "Show older ones" })) {
      const pages = asked("profile.unlocks").length;
      await user.click(more);
      await waitFor(() => expect(asked("profile.unlocks")).toHaveLength(pages + 1));
      await waitFor(() => expect(page.queryByRole("button", { name: "Show older ones", busy: true })).toBeNull());
    }
    expect(days()).toBeGreaterThan(before);
    expect(page.getByText(/^It all began here, on /)).toBeTruthy();
  });

  it("counts an achievement earned in both modes once a day, and shows it again on another day", async () => {
    const at = new Date(2026, 4, 20, 21, 0).getTime();
    const twice: ProfileUnlock = {
      achievement: {
        id: 7, title: "Twice", description: "Do it", points: 5, badge_url: "", badge_locked_url: "", unlocked: true, unlocked_at: at, rarity: 12, unlocks: 3, type: null,
      },
      ra: { game_id: 1, title: "Quarry Runner", icon_url: null }, console_name: "SNES", at, hardcore: false,
    };
    const { user, page } = await openProfile({}, ({ mock }) => {
      const unlocks = [{ ...twice, hardcore: true }, twice, { ...twice, at: at - 3 * 86_400_000 }];
      answer(mock, "profile.unlocks", (): Unlocks => ({ unlocks, next: null }));
    });
    await user.click(await page.findByRole("tab", { name: "Timeline" }));
    const badges = await page.findAllByRole("button", { name: /^Twice\. Rare/ });
    expect(badges.map((b) => /hardcore/.test(b.getAttribute("aria-label")!))).toEqual([true, false]);
    expect(page.getAllByText("1 achievement")).toHaveLength(2);
  });

  it("keeps the days on screen when older ones fail, and tries again when asked", async () => {
    let fail = true;
    const { user, page } = await openProfile({}, ({ mock }) => {
      const call = mock.call.bind(mock);
      mock.call = async (method, params) => {
        if (fail && method === "profile.unlocks" && (params as { before?: number }).before) throw { code: "network", message: "timed out" };
        return call(method, params);
      };
    });
    await user.click(await page.findByRole("tab", { name: "Timeline" }));
    await user.click(await page.findByRole("button", { name: "Show older ones" }));
    expect(await page.findByText("Older unlocks could not be read")).toBeTruthy();
    const days = page.getAllByRole("heading", { level: 3 }).length;
    fail = false;
    await user.click(page.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(page.getAllByRole("heading", { level: 3 }).length).toBeGreaterThan(days));
  });
});

describe("the profile without everything", () => {
  it("comes back at once when a new key replaces one that stopped working", async () => {
    let bad = true;
    const { user, page } = await openProfile({}, ({ mock }) => {
      const call = mock.call.bind(mock);
      mock.call = async (method, params) => {
        if (method === "account.set_web_key") bad = false;
        else if (bad && method.startsWith("profile.")) throw { code: "auth_failed", message: "rejected" };
        return call(method, params);
      };
    });
    const wanted = await region("Your key no longer works");
    await user.type(wanted.getByLabelText("Your key"), "a-good-one{Enter}");
    expect(await page.findByText("One more room and then bed")).toBeTruthy();
    expect(page.queryByText("Your key no longer works")).toBeNull();
  });

  it("still shows what the token allows without a key, and takes one right there", async () => {
    const { user, page, asked } = await openProfile({ scene: "nokey" });
    expect(await page.findByText("The rarest you have in the games of your library.")).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Closest to completion" })).toBeTruthy();
    expect(page.queryByRole("tablist")).toBeNull();
    expect(asked("profile.get")).toEqual([]);
    const wanted = await region("The rest of your profile");
    await user.type(wanted.getByLabelText("Your key"), "a-good-one{Enter}");
    expect(await page.findByText("One more room and then bed")).toBeTruthy();
    expect(page.queryByRole("region", { name: "The rest of your profile" })).toBeNull();
    expect(page.getByRole("tablist")).toBeTruthy();
    expect(document.activeElement).toBe(page.getByRole("heading", { level: 1 }));
  });

  it("asks for another key when the one it has is rejected", async () => {
    const { page } = await openProfile({}, ({ mock }) => {
      for (const method of ["profile.get", "profile.games", "profile.unlocks", "achievement.week"]) {
        answer(mock, method, () => Promise.reject({ code: "auth_failed", message: "Invalid key" }));
      }
    });
    expect((await region("Your key no longer works")).getByLabelText("Your key")).toBeTruthy();
    expect(page.queryByText(/username and password/)).toBeNull();
  });

  it("offers to connect an account when there is none", async () => {
    const { user, page, asked } = await openProfile({ scene: "loggedout" });
    await user.click(await page.findByRole("button", { name: "Connect account" }));
    expect(await screen.findByLabelText("Username")).toBeTruthy();
    expect(asked("profile.get")).toEqual([]);
  });

  it("proposes a first game to who has not unlocked anything", async () => {
    const { page } = await openProfile({ scene: "newcomer" });
    expect(await page.findByText("The first achievement you unlock goes here.")).toBeTruthy();
    const start = await region("A good place to start");
    expect(start.getByText(/^\d+ achievements to discover$/)).toBeTruthy();
    expect(await page.findByText(/^No games yet/)).toBeTruthy();
  });

  it("says once that nobody answers, and comes back by itself", async () => {
    const { mock, page } = await openProfile({ scene: "offline" });
    expect(await page.findByText("Your profile could not be read")).toBeTruthy();
    expect(page.getAllByRole("alert").filter((e) => e.textContent)).toHaveLength(1);
    expect(page.getByRole("heading", { level: 1, name: "robin" })).toBeTruthy();
    Object.assign(mock, { scene: "library" });
    act(() => mock.emit({ event: "server.changed", data: "online" }));
    expect(await page.findByText("One more room and then bed")).toBeTruthy();
    await waitFor(() => expect(page.queryByText("Your profile could not be read")).toBeNull());
  });

  it("says that it is looking while the unlocks are on their way", async () => {
    let arrive = (_: Unlocks) => {};
    // Without a shelf there is nothing else to show meanwhile.
    const { page } = await openProfile({ scene: "empty" }, ({ mock }) => {
      answer(mock, "profile.unlocks", () => new Promise<Unlocks>((resolve) => (arrive = resolve)));
    });
    expect(await page.findByText(/^Looking for the rarest/)).toBeTruthy();
    expect(await page.findByText("One more room and then bed")).toBeTruthy();
    await act(async () => arrive({ unlocks: [], next: null }));
    expect(await page.findByText("The first achievement you unlock goes here.")).toBeTruthy();
  });
});
