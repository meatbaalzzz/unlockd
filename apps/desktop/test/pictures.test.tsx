import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Cover, Hero } from "../src/art/Cover";
import { watchPointer } from "../src/pointer";
import type { Memory } from "../src/state/app";
import { button, open } from "./open";

const img = (container: HTMLElement, kind: string) => container.querySelector<HTMLImageElement>(`img.${kind}`);

/** jsdom reads no pictures, so this says how large one was. */
function arrive(image: HTMLImageElement, width: number, height: number) {
  Object.defineProperties(image, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  fireEvent.load(image);
}

describe("the cover of a game without one", () => {
  const cover = (container: HTMLElement) => container.querySelector<HTMLElement>(".cover")!;

  it("is painted until its box is here, and a box that lies down keeps its shape", () => {
    const { container, unmount } = render(<Cover name="Harbour" src={null} boxart="lying.png" />);
    expect(container.querySelector(".cover__name")).toBeTruthy();
    arrive(img(container, "cover__box")!, 512, 256);
    expect(container.querySelector(".cover__name")).toBeNull();
    expect(cover(container).dataset["box"]).toBe("lying");
    expect(cover(container).style.getPropertyValue("--shape")).toBe("2");
    unmount();
    // The next time nothing moves.
    expect(cover(render(<Cover name="Harbour" src={null} boxart="lying.png" />).container).dataset["box"]).toBe("lying");
  });

  it("is filled by a box that stands", () => {
    const { container } = render(<Cover name="Harbour" src={null} boxart="standing.png" />);
    arrive(img(container, "cover__box")!, 360, 512);
    expect(container.querySelector(".cover__name")).toBeNull();
    expect(cover(container).dataset["box"]).toBeUndefined();
  });

  it("falls back from one picture to the next", () => {
    const { container } = render(<Cover name="Harbour" src="cover.png" boxart="box.png" />);
    expect(img(container, "cover__box")).toBeNull();
    fireEvent.error(container.querySelector("img")!);
    fireEvent.error(img(container, "cover__box")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".cover__name")!.textContent).toBe("Harbour");
  });

  it("has its screens behind its heading, once all of them are here", () => {
    const pictures = { boxart_url: null, title_url: "title.png", screenshot_url: "play.png" };
    const { container } = render(<Hero name="Harbour" src={null} pictures={pictures} />);
    const [play, title] = container.querySelectorAll<HTMLImageElement>(".hero__strip > img");
    expect([play!.getAttribute("src"), title!.getAttribute("src")]).toEqual(["play.png", "title.png"]);
    fireEvent.load(play!);
    expect(container.querySelector("svg")).toBeTruthy();
    fireEvent.error(title!);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector('[src="title.png"]')).toBeNull();
  });
});

describe("the pictures of RetroAchievements", () => {
  const away = "Night Bus to Meridian";
  const box = async () => waitFor(() => {
    const goals = within(screen.getByRole("region", { name: "Closest to completion" }));
    const found = img(goals.getByRole("button", { name: new RegExp(`^${away}`) }), "cover__box");
    expect(found).toBeTruthy();
    return found!;
  });

  it("are asked for once and remembered", async () => {
    const content: Record<string, string> = {};
    const memory: Memory = { getItem: (key) => content[key] ?? null, setItem: (key, value) => void (content[key] = value) };
    const first = await open({}, memory);
    await first.user.click(await button("Profile"));
    const url = (await box()).src;
    const id = first.app.store.get().profileGames!.value!.find((g) => g.ra.title === away)!.ra.game_id;
    expect(first.asked("ra.set")).toContainEqual({ game_id: id });
    first.view.unmount();

    const second = await open({}, memory);
    await second.user.click(await button("Profile"));
    expect((await box()).src).toBe(url);
    expect(second.asked("ra.set")).not.toContainEqual({ game_id: id });
  });
});

describe("the ring around what has the focus", () => {
  let stop = () => {};
  afterEach(() => stop());
  const marked = () => document.documentElement.dataset["input"] === "pointer";

  it("stays away when a dialog opened with a click closes, until the keyboard moves", async () => {
    stop = watchPointer();
    const { user } = await open();
    await user.click(await button("Profile"));
    const showcase = within(await screen.findByRole("region", { name: "Showcase" }));
    await user.click((await showcase.findAllByRole("button"))[1]!);
    await screen.findByRole("dialog");
    await user.keyboard("{ArrowRight}{Escape}");
    expect(marked()).toBe(true);
    await user.keyboard("{Tab}");
    expect(marked()).toBe(false);
  });
});

it("the button that folds the rail comes right after the places", async () => {
  await open();
  const fold = await button("Fold the menu");
  expect(fold.closest(".rail__fold")!.previousElementSibling!.tagName).toBe("NAV");
});
