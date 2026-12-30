import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MockTransport } from "../src/client/mock";
import type { Achievement } from "../src/client/types";
import { createI18n } from "../src/i18n";
import { whoHasIt } from "../src/i18n/share";
import { arrange } from "../src/state/set";
import { badges, openGame } from "./open";

const LONG = { timeout: 4000 };
const dialog = async (name: string | RegExp) => within(await screen.findByRole("dialog", { name }));
const setOf = (mock: MockTransport, id = "lantern-of-ossel") => mock.sets.get(id)!.achievements;
/** Gives the achievements of the mock numbers that a person can check. */
function rewrite(mock: MockTransport, changes: Partial<Achievement>[], id?: string) {
  changes.forEach((change, i) => Object.assign(setOf(mock, id)[i]!, change));
}

describe("the dialog of an achievement", () => {
  it("says what it is, how rare it is and when you got it", async () => {
    const { user, mock } = await openGame("Lantern of Ossel", { scene: "private" });
    const { title, description } = setOf(mock)[4]!;
    await user.click((await badges())[4]!);
    const facts = await dialog(title);
    expect(facts.getByText(description)).toBeTruthy();
    expect(facts.getByText("Legendary")).toBeTruthy();
    expect(facts.getByText("0.92% have it: 530 of 57,688")).toBeTruthy();
    expect(facts.getByText(/^Unlocked on \w+ \d+, \d{4}$/)).toBeTruthy();
    await user.click(facts.getByRole("link", { name: /See it on RetroAchievements/ }));
    expect(mock.opened[0]).toMatch(/^https:\/\/retroachievements\.org\/achievement\/\d+$/);
  });

  it("walks the set as it is filtered, and goes back to the badge you ended on", async () => {
    const { user, page, mock } = await openGame("Lantern of Ossel");
    const locked = setOf(mock).slice(17);
    await user.click(page.getByRole("radio", { name: "Locked 12" }));
    const [start, , third] = await badges();
    act(() => start!.focus());
    await user.keyboard("{Enter}");
    const first = await dialog(locked[0]!.title);
    expect(first.getByText("Still missing")).toBeTruthy();
    const back = first.getByRole("button", { name: "Previous achievement" });
    expect(back.getAttribute("aria-disabled")).toBe("true");
    await user.keyboard("{ArrowLeft}{ArrowRight}{ArrowRight}");
    await dialog(locked[2]!.title);
    await user.keyboard("{ArrowLeft}");
    const second = await dialog(locked[1]!.title);
    await user.click(second.getByRole("button", { name: "Next achievement" }));
    await dialog(locked[2]!.title);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(third));
  });

  it("opens from the list too", async () => {
    const { user, page, mock } = await openGame("Lantern of Ossel");
    await badges();
    await user.click(page.getByRole("radio", { name: "List" }));
    const { title } = setOf(mock)[1]!;
    const heading = page.getByRole("heading", { level: 3, name: title });
    await user.click(within(heading).getByRole("button"));
    await dialog(title);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(page.getByRole("radio", { name: "Grid" }));
  });

  it("is complete without other people, and does not ask about them", async () => {
    const { user, asked } = await openGame("Lantern of Ossel", { scene: "private" });
    await user.click((await badges())[2]!);
    await screen.findByRole("dialog");
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(document.querySelector("dialog[open]")!.textContent).not.toMatch(/comment|key|Made by/i);
    expect([...asked("achievement.comments"), ...asked("achievement.recent"), ...asked("achievement.detail")]).toEqual([]);
  });

  it("explains in one line what a web key would add", async () => {
    const { user, asked } = await openGame("Lantern of Ossel", { scene: "nokey" });
    await user.click((await badges())[8]!);
    const facts = within(await screen.findByRole("dialog"));
    expect(facts.getByText("20.1% of players have it")).toBeTruthy();
    expect(facts.queryByRole("tablist")).toBeNull();
    await user.click(facts.getByRole("button", { name: "Add it" }));
    expect(await screen.findByLabelText("Your key")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(asked("achievement.detail")).toEqual([]);
    // The page behind could not take the focus until the dialog had closed.
    await waitFor(() => expect(screen.getByRole("main").contains(document.activeElement)).toBe(true));
  });

  it("asks for comments and unlocks when they are seen, and shows words as words", async () => {
    const { user, mock, asked } = await openGame("Lantern of Ossel");
    const at = setOf(mock).findIndex((a) => a.id % 6 === 2);
    const { id } = setOf(mock)[at]!;
    await user.click((await badges())[at]!);
    const facts = within(await screen.findByRole("dialog"));
    await user.click(await facts.findByRole("button", { name: "Show more" }, LONG));
    await waitFor(() => expect(facts.getAllByRole("listitem")).toHaveLength(40), LONG);
    await user.click(facts.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(facts.getAllByRole("listitem")).toHaveLength(47), LONG);
    expect(facts.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(facts.getAllByText(/<b>evil<\/b>/).length).toBeGreaterThan(0);
    expect(facts.getAllByText(/https:\/\/example\.org/).length).toBeGreaterThan(0);
    expect(facts.getAllByRole("link")).toHaveLength(1);
    expect(asked("achievement.recent")).toEqual([]);
    await user.click(facts.getByRole("tab", { name: "Latest unlocks" }));
    await waitFor(() => expect(asked("achievement.recent")).toEqual([{ id }]), LONG);
    expect((await facts.findAllByText("Hardcore", {}, LONG)).length).toBeGreaterThan(0);
  });

  it("says when it could not ask, and asks again", async () => {
    const { user, mock } = await openGame("Lantern of Ossel");
    const call = mock.call.bind(mock);
    const broken = vi.spyOn(mock, "call").mockImplementation((method, params) =>
      method === "achievement.comments" ? Promise.reject({ code: "network", message: "timed out" }) : call(method, params));
    await user.click((await badges())[setOf(mock).findIndex((a) => a.id % 6 === 4)]!);
    const facts = within(await screen.findByRole("dialog"));
    expect((await facts.findByRole("alert", {}, LONG)).textContent).toContain("RetroAchievements is not answering");
    broken.mockRestore();
    await user.click(facts.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(facts.getAllByRole("listitem")).toHaveLength(1), LONG);
  });
});

describe("the wall", () => {
  it("puts the set in the order you ask for", async () => {
    const { user, page, mock } = await openGame("Lantern of Ossel");
    const names = async () => (await badges()).slice(0, 3).map((o) => o.getAttribute("aria-label")!.split(".")[0]);
    await badges();
    rewrite(mock, setOf(mock).map((_, i) => ({ title: `No ${i}`, rarity: 30, points: 5 })));
    rewrite(mock, [{ rarity: 90 }, { points: 50 }, { rarity: 0.5 }, { rarity: 60, points: 25 }]);
    // The page asks again when the key of the account changes.
    mock.account = { ...mock.account!, web_api: false };
    act(() => mock.emit({ event: "account.changed", data: mock.account }));
    await waitFor(async () => expect(await names()).toContain("No 0"));
    expect(await names()).toEqual(["No 0", "No 1", "No 2"]);
    const order = page.getByRole("combobox", { name: "Order" });
    await user.selectOptions(order, "Rarest");
    expect(await names()).toEqual(["No 2", "No 1", "No 4"]);
    await user.selectOptions(order, "Easiest");
    expect(await names()).toEqual(["No 0", "No 3", "No 1"]);
    await user.selectOptions(order, "Points");
    expect(await names()).toEqual(["No 1", "No 3", "No 0"]);
  });

  it("counts what you have of each tier", async () => {
    const { page } = await openGame("Lantern of Ossel");
    const tiers = within(await page.findByRole("list", { name: "By rarity" })).getAllByRole("listitem");
    expect(tiers.map((tier) => tier.textContent)).toEqual([
      "Common 3/43 of 4", "Uncommon 4/54 of 5", "Rare 5/75 of 7", "Epic 3/83 of 8", "Legendary 2/52 of 5",
    ]);
  });

  it("suggests what most people have and you do not, and counts down at the end", async () => {
    const { user, page } = await openGame("Lantern of Ossel");
    const reach = within(await page.findByRole("region", { name: "Within reach" }));
    const next = reach.getAllByRole("button");
    expect(next.map((b) => /\d+\.\d%/.exec(b.textContent!)![0])).toEqual(["52.7%", "43.5%", "13.7%"]);
    expect(reach.queryByText(/left to complete/)).toBeNull();
    await user.click(next[1]!);
    expect((await screen.findByRole("dialog")).textContent).toContain("43.5% have it");
  });

  it("does not suggest anything where nothing can unlock", async () => {
    const { page } = await openGame("The Clockwork Orchard");
    await badges();
    expect(page.queryByRole("region", { name: "Within reach" })).toBeNull();
  });

  it("keeps in its place what unlocks before your eyes", () => {
    const a = (id: number, unlocked: boolean, rarity: number) => ({ id, unlocked, rarity, points: 5 }) as Achievement;
    const set = [a(1, false, 80), a(2, true, 40), a(3, true, 10)];
    expect(arrange(set, "all", "mine").map((x) => x.id)).toEqual([2, 3, 1]);
    expect(arrange(set, "all", "mine", [3]).map((x) => x.id)).toEqual([2, 1, 3]);
    expect(arrange(set, "locked", "mine", [3]).map((x) => x.id)).toEqual([1, 3]);
    expect(arrange(set, "unlocked", "mine", [3]).map((x) => x.id)).toEqual([2, 3]);
  });
});

describe("the last achievement of a set", () => {
  it("fills in where you are looking, and the set is celebrated once", async () => {
    const { user, page, mock } = await openGame("Nine Lives of Juno");
    expect(await page.findByText("1 left to complete the set")).toBeTruthy();
    const last = setOf(mock, "nine-lives-of-juno")[15]!.title;
    await user.click(page.getByRole("button", { name: new RegExp(`^${last}`) }));
    const facts = await dialog(last);
    expect(facts.getByText("Still missing")).toBeTruthy();
    act(() => void mock.play("nine-lives-of-juno"));
    act(() => void mock.unlock());
    expect(await facts.findByText(/^Unlocked on/)).toBeTruthy();
    // Above the dialog, which is above the page.
    await waitFor(() => expect(document.querySelector("dialog[open] .u-celebration")).not.toBeNull(), LONG);
    expect(document.querySelectorAll(".u-celebration")).toHaveLength(1);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector(".u-celebration")).toBeNull(), LONG);
    act(() => mock.end());
    await act(() => new Promise((resolve) => setTimeout(resolve, 1600)));
    expect(document.querySelector(".u-celebration")).toBeNull();
    expect(page.queryByText(/left to complete/)).toBeNull();
  });

  it("is not celebrated again for a set that was already complete", async () => {
    await openGame("Copper Canyon Rally");
    await badges();
    await act(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    expect(document.querySelector(".u-celebration")).toBeNull();
  });
});

describe("how many have it", () => {
  it("never says that nobody does when somebody does", () => {
    const en = createI18n("en");
    expect(whoHasIt(0, 3, 100_000, en)).toBe("<0.01% have it: 3 of 100,000");
    expect(whoHasIt(0.42, null, null, en)).toBe("0.42% of players have it");
    expect(whoHasIt(null, 0, 100_000, en)).toBe("Nobody has it yet");
  });
});
