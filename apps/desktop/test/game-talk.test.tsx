import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockTransport } from "../src/client/mock";
import { badges, openGame } from "./open";

const LONG = { timeout: 4000 };

/** jsdom draws nothing, so the test says what comes near. */
const watched = new Map<Element, () => void>();
const approach = () => act(() => [...watched].forEach(([element, notify]) => element.matches(".community") && notify()));

beforeEach(() => {
  watched.clear();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly tell: (entries: object[]) => void) {}
    observe(target: Element) {
      watched.set(target, () => this.tell([{ target, isIntersecting: true }]));
    }
    unobserve(target: Element) {
      watched.delete(target);
    }
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

const region = async (name: string) => within(await screen.findByRole("region", { name }, LONG));
/** The numbers the mock invents for a game depend on its id: [masters, comments]. */
const expected = (id: number) => [id % 3 === 0 ? 0 : 10, [2, 38, 0, 24][id % 4]!] as const;
const idOf = (name: string) => [...new MockTransport().sets.values()].find((s) => s.ra.title === name)!.ra.game_id;
const NAMES = ["Lantern of Ossel", "Copper Canyon Rally", "Tidebreaker 3", "Moth Kingdom", "Nine Lives of Juno", "The Clockwork Orchard", "Hollow Harbor"];
const gameWith = (want: (masters: number, comments: number) => boolean) => NAMES.find((name) => want(...expected(idOf(name))))!;

describe("the end of a game's page", () => {
  it("asks when you come near, then says who mastered it and what people say", async () => {
    const name = gameWith((masters, comments) => masters > 0 && comments > 20);
    const { user, asked } = await openGame(name);
    await badges();
    expect(asked("ra.comments")).toEqual([]);
    expect(asked("ra.masters")).toEqual([]);
    approach();
    const masters = await region("Mastered lately");
    expect(masters.getAllByRole("listitem")).toHaveLength(10);
    expect(masters.getByText("In hardcore mode")).toBeTruthy();
    const comments = await region("Comments");
    await user.click(await comments.findByRole("button", { name: "Show more" }, LONG));
    await waitFor(() => expect(comments.getAllByRole("listitem")).toHaveLength(expected(idOf(name))[1]), LONG);
    expect(asked("ra.comments")).toEqual([{ game_id: idOf(name) }, { game_id: idOf(name), offset: 20 }]);
  });

  it("leaves out the masters when there are none", async () => {
    await openGame(gameWith((masters) => masters === 0));
    await badges();
    approach();
    await region("Comments");
    expect(screen.queryByRole("region", { name: "Mastered lately" })).toBeNull();
  });

  it.each(["private", "nokey"] as const)("is not there when %s", async (scene) => {
    const { asked } = await openGame("Lantern of Ossel", { scene });
    await badges();
    expect(document.querySelector(".community")).toBeNull();
    approach();
    expect([...asked("ra.comments"), ...asked("ra.masters")]).toEqual([]);
  });
});
