import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { badges, button, card, open, openGame } from "./open";

describe("the first run", () => {
  it("goes from the account to the library", async () => {
    const { mock, user, asked } = await open({ scene: "onboarding" });
    await screen.findByRole("heading", { name: "Connect your RetroAchievements account" });

    await user.click(await button("Connect"));
    expect(document.activeElement).toBe(screen.getByLabelText("Username"));
    expect(screen.getByText("Write your username.")).toBeTruthy();
    expect(asked("account.login")).toEqual([]);

    await user.type(screen.getByLabelText("Username"), "robin");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(await button("Connect"));
    expect(await screen.findByText(/did not accept that username and password/)).toBeTruthy();

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "right{Enter}");
    const title = await screen.findByRole("heading", { name: "Find your games" });
    expect(document.activeElement).toBe(title);

    // What is installed comes ticked; what is not, does not.
    const ghost = await screen.findByRole<HTMLInputElement>("checkbox", { name: /Kite Season/ });
    expect(ghost.checked).toBe(false);
    await user.click(await button("Select all"));
    expect(ghost.checked).toBe(true);
    await user.click(await button("Select none"));
    await user.click(screen.getByRole("checkbox", { name: /Salt and Signal/ }));
    await user.click(await button("Import 1 game"));
    expect(await screen.findByText("1 game added to your library")).toBeTruthy();
    expect(asked("quiver.import")).toEqual([{ ids: ["salt-and-signal"] }]);

    await user.click(await button("Continue"));
    await screen.findByRole("heading", { name: "Pick a notification" });
    await user.click(screen.getByRole("radio", { name: /Arcade/ }));
    await user.click(await button("Go to my library"));
    expect(await screen.findByRole("heading", { name: /Library/ })).toBeTruthy();
    await waitFor(() => expect(mock.settings).toMatchObject({ onboarded: true, overlay: { theme: "arcade" } }));
  });

  it("offers to add games by hand when Quiver is not there", async () => {
    const { user } = await open({ scene: "onboarding" });
    await user.click(await button("Skip"));
    expect(await screen.findByRole("heading", { name: "Find your games" })).toBeTruthy();
  });
});

describe("the library", () => {
  it("searches, filters and says when nothing is left", async () => {
    const { user } = await open();
    await card("Lantern of Ossel");
    await user.keyboard("/");
    const search = screen.getByRole("searchbox", { name: "Search games" });
    expect(document.activeElement).toBe(search);
    await user.keyboard("harb");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Lantern/ })).toBeNull());
    expect(await card("Hollow Harbor")).toBeTruthy();
    await user.keyboard("zzz");
    expect(await screen.findByText("No game is called “harbzzz”.")).toBeTruthy();
    await user.click(await button("Show all games"));
    await user.click(screen.getByRole("radio", { name: "To set up" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Lantern/ })).toBeNull());
    expect((await card("Quarry Quest")).textContent).toContain("Console not known");
  });

  it("frames what is completed and nothing else", async () => {
    await open();
    const done = await card("Copper Canyon Rally");
    await waitFor(() => expect(done.querySelector("[data-complete]")).toBeTruthy());
    expect((await card("Moth Kingdom")).querySelector("[data-complete]")).toBeNull();
  });

  it("adds a game by hand", async () => {
    const { mock, user, asked } = await open({ scene: "empty" });
    await user.click(await button("Add one by hand"));
    const dialog = within(await screen.findByRole("dialog", { name: "Add a game" }));
    await user.click(dialog.getByRole("button", { name: "Add to library" }));
    expect(dialog.getByText("Write a name so you can recognise it.")).toBeTruthy();
    await user.type(dialog.getByLabelText("Name"), "Quarry Quest");
    await user.selectOptions(dialog.getByLabelText("Original console"), "3");
    mock.nextPick = "/home/robin/roms/quarry.sfc";
    await user.click(dialog.getAllByRole("button", { name: "Browse" })[0]!);
    expect(await dialog.findByTitle("/home/robin/roms/quarry.sfc")).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Add to library" }));
    expect(await card("Quarry Quest")).toBeTruthy();
    expect(asked("library.add")).toEqual([{ name: "Quarry Quest", kind: "unknown", rom: "/home/robin/roms/quarry.sfc", console_id: 3 }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the session on top and takes it away", async () => {
    const { mock } = await open();
    await card("Lantern of Ossel");
    act(() => void mock.play("lantern-of-ossel"));
    const strip = within(await screen.findByRole("region", { name: "Lantern of Ossel" }));
    expect(strip.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("17 of 29 achievements");
    let title = "";
    act(() => void (title = mock.unlock()!.title));
    expect(await strip.findByText(title)).toBeTruthy();
    expect(strip.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("18 of 29 achievements");
    act(() => mock.end());
    await waitFor(() => expect(screen.queryByRole("region", { name: "Lantern of Ossel" })).toBeNull());
  });

  it.each([
    ["offline", /RetroAchievements is not answering\. You can browse/],
    ["loggedout", /Connect your RetroAchievements account to see/],
    ["warnings", /Unlockd found a problem when it started/],
    ["failing", /Your library could not be read/],
    ["empty", /Your shelf is empty/],
    ["noset", /has no achievements on RetroAchievements yet/],
    ["identifying", /Finding out which game this is/],
    ["missing", /The background service is missing/],
    ["broken", /The background service did not start/],
    ["starting", /The background service is waking up/],
  ] as const)("explains itself when %s", async (scene, text) => {
    await open({ scene });
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  });

  it("keeps working on screen when the daemon stops, and starts it again", async () => {
    const { mock, user } = await open();
    await card("Lantern of Ossel");
    act(() => mock.stop());
    expect(await screen.findByText("Unlockd stopped")).toBeTruthy();
    expect(await card("Lantern of Ossel")).toBeTruthy();
    await user.click(await button("Start Unlockd"));
    await waitFor(() => expect(screen.queryByText("Unlockd stopped")).toBeNull(), { timeout: 2000 });
  });
});

describe("a game", () => {
  it("shows its set, walks it with the keyboard and filters it", async () => {
    const { user, page } = await openGame("Lantern of Ossel");
    const options = await badges();
    expect(options).toHaveLength(29);
    act(() => options[0]!.focus());
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(options[2]);
    expect(options[2]!.getAttribute("aria-selected")).toBe("true");
    expect(options.filter((o) => o.tabIndex === 0)).toHaveLength(1);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(options[28]);
    await user.click(page.getByRole("radio", { name: "Unlocked 17" }));
    expect(await badges()).toHaveLength(17);
    await user.click(page.getByRole("radio", { name: "List" }));
    expect(page.queryByRole("listbox")).toBeNull();
    expect(page.getAllByRole("heading", { level: 3 })).toHaveLength(17);
    await user.click(page.getByRole("radio", { name: "Grid" }));
  });

  it("opens its page outside and starts the game", async () => {
    const { user, page, mock, asked } = await openGame("Lantern of Ossel");
    await user.click(page.getByRole("link", { name: /Open on RetroAchievements/ }));
    expect(mock.opened).toHaveLength(1);
    expect(mock.opened[0]).toMatch(/^https:\/\/retroachievements\.org\/game\/\d+$/);
    await user.click(page.getByRole("button", { name: "Play" }));
    expect(asked("library.launch")).toEqual([{ id: "lantern-of-ossel" }]);
  });

  it("keeps the button that unlinks at the very end, and asks first", async () => {
    const { user, page, mock, asked } = await openGame("Moth Kingdom");
    await badges();
    const buttons = page.getAllByRole("button");
    const unlink = buttons.filter((b) => b.textContent === "Unlink game");
    const last = buttons.filter((b) => !b.getAttribute("aria-label")).at(-1);
    expect(unlink).toEqual([last]);
    await user.click(unlink[0]!);
    let question = within(await screen.findByRole("dialog", { name: "Unlink Moth Kingdom?" }));
    await user.click(question.getByRole("button", { name: "Keep it" }));
    expect(asked("library.remove")).toEqual([]);
    await user.click(unlink[0]!);
    question = within(await screen.findByRole("dialog", { name: "Unlink Moth Kingdom?" }));
    await user.click(question.getByRole("button", { name: "Unlink game" }));
    await waitFor(() => expect(mock.games.some((g) => g.id === "moth-kingdom")).toBe(false));
    expect(await screen.findByRole("heading", { level: 1, name: /Library/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Moth Kingdom/ })).toBeNull();
  });

  it("offers a request to copy when the port is not ready, and sends nothing", async () => {
    const { user, page, mock } = await openGame("The Clockwork Orchard");
    const before = mock.calls.length;
    await user.click(page.getByRole("button", { name: "Copy a request for the developer" }));
    expect(await page.findByText("Copied")).toBeTruthy();
    expect(mock.copied[0]).toContain("the-clockwork-orchard-decomp");
    expect(mock.opened).toEqual([]);
    expect(mock.calls.slice(before).filter((c) => c.method !== "game.achievements")).toEqual([]);
  });

  it("links a ROM and shows the set it brings", async () => {
    const { user, page, asked } = await openGame("Paper Comet");
    expect(page.getByText(/Unlockd identifies a game by its ROM/)).toBeTruthy();
    await user.click(page.getByRole("button", { name: "Link ROM" }));
    expect(await badges()).toHaveLength(20);
    expect(asked("library.link_rom")).toEqual([{ id: "paper-comet", path: "/home/robin/roms/new-game.sfc" }]);
  });

  it("asks for the console, and nothing else, when it is not known", async () => {
    const { page } = await openGame("Quarry Quest");
    expect(page.getByText("We don’t know which console this comes from")).toBeTruthy();
    expect(page.queryByText(/Unlockd identifies a game by its ROM/)).toBeNull();
  });

  it("does not promise anything for consoles without sets", async () => {
    const { page } = await openGame("Under a Velvet Sun");
    expect(page.getByText("No achievements for this console")).toBeTruthy();
    expect(page.queryByRole("heading", { name: "Achievements" })).toBeNull();
  });
});

describe("settings", () => {
  it("change the language and the colours at once", async () => {
    const { mock, user } = await open();
    await card("Lantern of Ossel");
    await user.keyboard("{Control>}4{/Control}");
    await user.click(await button("Language"));
    await user.click(screen.getByRole("radio", { name: /Español/ }));
    expect(await screen.findByRole("heading", { name: "Idioma" })).toBeTruthy();
    expect(document.documentElement.lang).toBe("es");
    await user.click(await button("Apariencia"));
    await user.click(screen.getByRole("radio", { name: /Hueso/ }));
    expect(document.documentElement.dataset["appearance"]).toBe("bone");
    await waitFor(() => expect(mock.settings).toMatchObject({ language: "es", appearance: "bone" }));
  });

  it("disconnect the account and offer to connect another", async () => {
    const { user } = await open();
    await button("Account: robin");
    await user.click(await button("Settings"));
    await user.click(await button("Disconnect"));
    expect(await screen.findByLabelText("Username")).toBeTruthy();
  });

  it("keep a web key only if RetroAchievements accepts it, and forget it when asked", async () => {
    const { mock, user, asked } = await open({ scene: "nokey" });
    await button("Account: robin");
    await user.click(await button("Settings"));
    const part = within(screen.getByRole("region", { name: "Web API key" }));
    const field = part.getByLabelText<HTMLInputElement>("Your key");
    expect(field.type).toBe("password");
    await user.click(part.getByRole("button", { name: "Check and save" }));
    expect(part.getByText("Paste your key first.")).toBeTruthy();
    expect(asked("account.set_web_key")).toEqual([]);
    await user.click(part.getByRole("link", { name: /Open your settings there/ }));
    expect(mock.opened).toEqual(["https://retroachievements.org/settings"]);

    await user.type(field, "wrong{Enter}");
    expect(await part.findByText(/did not accept that key/)).toBeTruthy();
    await user.clear(field);
    await user.type(field, "  a-good-one {Enter}");
    expect(await part.findByText(/^Saved\./)).toBeTruthy();
    expect(asked("account.set_web_key").at(-1)).toEqual({ key: "a-good-one" });
    expect(document.body.innerHTML).not.toContain("a-good-one");

    await user.click(part.getByRole("button", { name: "Remove" }));
    expect(await part.findByLabelText("Your key")).toBeTruthy();
    expect(asked("account.set_web_key").at(-1)).toEqual({ key: null });
  });

  it("send a real notification only when asked", async () => {
    const { user, asked } = await open();
    await card("Lantern of Ossel");
    await user.click(await button("Settings"));
    await user.click(await button("Notifications"));
    expect(asked("overlay.preview")).toEqual([]);
    await user.click(await button("Show it on my screen"));
    expect(asked("overlay.preview")).toHaveLength(1);
  });

  it("keep the options of the notifications beside the preview, or put them away", async () => {
    const { mock, user, asked } = await open();
    await card("Lantern of Ossel");
    await user.click(await button("Settings"));
    await user.click(await button("Notifications"));
    const options = () => screen.queryByRole("complementary", { name: "Options" });
    expect(screen.getByRole("img", { name: "Preview: Unlockd, Top right" })).toBeTruthy();
    await user.click(within(options()!).getByRole("radio", { name: "Pocket" }));
    expect(screen.getByRole("img", { name: "Preview: Pocket, Top right" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Challenges" }));
    await user.click(await screen.findByRole("radio", { name: "All of it" }));
    await user.click(screen.getByRole("switch", { name: "Same style as the notification" }));
    await user.click(await screen.findByRole("radio", { name: "Arcade" }));
    await waitFor(() => expect(mock.settings.overlay).toMatchObject({
      theme: "dmg", challenges: { detail: "full", theme: "arcade", position: "bottom-right", enabled: true },
    }));
    await user.click(await button("Show it on my screen"));
    expect(asked("overlay.preview_challenge")).toHaveLength(1);
    expect(asked("overlay.preview")).toEqual([]);

    const toggle = await button("Hide options");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await user.click(toggle);
    await waitFor(() => expect(options()).toBeNull());
    await user.click(await button("Show options"));
    // Where you left them.
    expect(screen.getByRole("tab", { name: "Challenges" }).getAttribute("aria-selected")).toBe("true");
  });

  it("offer the adaptive sound only where it works, and with a sound", async () => {
    const able = await open();
    await card("Lantern of Ossel");
    await able.user.click(await button("Settings"));
    await able.user.click(await button("Notifications"));
    await able.user.click(screen.getByRole("tab", { name: "Sound" }));
    const duck = () => screen.getByRole<HTMLInputElement>("switch", { name: "Adaptive sound" });
    expect(duck().disabled).toBe(true);
    await able.user.click(screen.getByRole("switch", { name: "Sound" }));
    await able.user.click(duck());
    await waitFor(() => expect(able.mock.settings.overlay).toMatchObject({ sound: true, duck: true }));
  });

  it("say what the adaptive sound needs", async () => {
    const { user } = await open({ scene: "private" });
    await card("Lantern of Ossel");
    await user.click(await button("Settings"));
    await user.click(await button("Notifications"));
    await user.click(screen.getByRole("tab", { name: "Sound" }));
    expect(screen.getByText(/needs PipeWire/)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("switch", { name: "Adaptive sound" }).disabled).toBe(true);
  });
});
