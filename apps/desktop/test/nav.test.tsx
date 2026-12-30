import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { button, card, open, openGame } from "./open";

const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const rail = () => within(screen.getByRole("navigation", { name: "Main" }));

describe("a page of its own for each game", () => {
  it("says its name to the window and to who is listening", async () => {
    await openGame("Lantern of Ossel");
    expect(document.activeElement).toBe(await heading("Lantern of Ossel"));
    expect(document.title).toBe("Lantern of Ossel · Unlockd");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(rail().getByRole("button", { name: "Library" }).getAttribute("aria-current")).toBe("true");
  });

  it("goes back to the shelf as you left it", async () => {
    const { user } = await open();
    await card("Lantern of Ossel");
    await user.click(screen.getByRole("radio", { name: "Ready" }));
    await user.type(screen.getByRole("searchbox"), "ossel");
    const main = screen.getByRole("main");
    main.scrollTop = 340;
    fireEvent.scroll(main);
    await user.click(await card("Lantern of Ossel"));
    await heading("Lantern of Ossel");
    expect(main.scrollTop).toBe(0);

    await user.click(await button("Back to Library"));
    expect(await heading(/Library/)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("ossel");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Ready" }).checked).toBe(true);
    expect(main.scrollTop).toBe(340);
    expect(document.activeElement).toBe(await card("Lantern of Ossel"));
    expect(document.title).toBe("Library · Unlockd");
  });

  it.each([
    ["Escape", (user: Awaited<ReturnType<typeof open>>["user"]) => user.keyboard("{Escape}")],
    ["Alt and the left arrow", (user) => user.keyboard("{Alt>}{ArrowLeft}{/Alt}")],
    ["the side button of the mouse", async () => void fireEvent.mouseUp(document.body, { button: 3 })],
  ] satisfies [string, (user: Awaited<ReturnType<typeof open>>["user"]) => Promise<unknown>][])("goes back with %s", async (_, act) => {
    const { user } = await openGame("Moth Kingdom");
    await act(user);
    expect(await heading(/Library/)).toBeTruthy();
    // There is nothing before the first page.
    await act(user);
    expect(await heading(/Library/)).toBeTruthy();
  });

  it("gives Escape to the dialog first", async () => {
    const { user, page } = await openGame("Moth Kingdom");
    await user.click(page.getByRole("button", { name: "Unlink game" }));
    await screen.findByRole("dialog", { name: "Unlink Moth Kingdom?" });
    fireEvent.mouseUp(document.body, { button: 3 });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await heading("Moth Kingdom")).toBeTruthy();
  });

  it("comes back from the settings to the game", async () => {
    const { user, page } = await openGame("Lantern of Ossel", { scene: "loggedout" });
    await user.click(page.getByRole("button", { name: "Connect account" }));
    expect(await screen.findByLabelText("Username")).toBeTruthy();
    await user.click(await button("Language"));
    await user.click(rail().getByRole("button", { name: "Settings" }));
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(await heading("Lantern of Ossel")).toBeTruthy();
  });

  it("closes when somebody else takes the game away", async () => {
    const { mock } = await openGame("Moth Kingdom");
    act(() => mock.emit({ event: "library.changed", data: mock.games.filter((g) => g.id !== "moth-kingdom") }));
    expect(await heading(/Library/)).toBeTruthy();
  });

  it("counts what unlocks while you look", async () => {
    const { mock, page } = await openGame("Lantern of Ossel");
    await page.findAllByRole("option");
    act(() => void mock.play("lantern-of-ossel"));
    act(() => void mock.unlock());
    await waitFor(() => expect(page.getAllByRole("progressbar")[0]!.getAttribute("aria-valuetext")).toBe("18 of 29 achievements"));
  });
});

describe("the settings", () => {
  it("open where you left them", async () => {
    const { user } = await open();
    await card("Lantern of Ossel");
    await user.keyboard("{Control>}4{/Control}");
    await user.click(await button("Language"));
    await user.keyboard("{Control>}1{/Control}");
    await heading(/Library/);
    await user.click(rail().getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Language" })).toBeTruthy();
  });
});

describe("the rail", () => {
  afterEach(() => {
    window.innerWidth = 1460;
  });

  it("folds with its button and with Ctrl+B, keeps its names, and remembers", async () => {
    const content: Record<string, string> = {};
    const memory = { getItem: (key: string) => content[key] ?? null, setItem: (key: string, value: string) => void (content[key] = value) };
    const { user, view } = await open({}, memory);
    const fold = await button("Fold the menu");
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    await user.click(fold);
    expect((await button("Unfold the menu")).getAttribute("aria-expanded")).toBe("false");
    expect(rail().getByRole("button", { name: "Settings" })).toBeTruthy();
    await user.keyboard("{Control>}b{/Control}");
    await button("Fold the menu");
    await user.keyboard("{Control>}b{/Control}");
    view.unmount();

    await open({}, memory);
    expect(await button("Unfold the menu")).toBeTruthy();
  });

  it("starts folded in a narrow window, without taking it for a preference", async () => {
    window.innerWidth = 960;
    const { app } = await open();
    expect(await button("Unfold the menu")).toBeTruthy();
    expect(app.store.get().folded).toBe(false);
  });
});
