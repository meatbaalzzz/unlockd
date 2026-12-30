import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockTransport } from "../src/client/mock";
import type { Challenge, ChallengeSettings, OverlaySettings, Toast } from "../src/client/types";
import { ChallengeLayer } from "../src/overlay/ChallengeLayer";
import type { ChallengesHost, Host } from "../src/overlay/host";
import { Overlay } from "../src/overlay/Overlay";

const toast = (title: string): Toast => ({
  kind: "achievement", title, description: "Did it.", points: 5, badge_url: null, game: null,
});

function setup() {
  const log: string[] = [];
  let on: Parameters<Host["listen"]>[0];
  const host: Host = {
    listen: async (handlers) => {
      on = handlers;
      log.push("listen");
    },
    ready: () => void log.push("ready"),
    show: async (width, height, position) => void log.push(`show ${position} ${width}x${height}`),
    hide: () => void log.push("hide"),
    sounding: (ms) => void log.push(`sounding ${ms > 1000 && ms < 4000}`),
  };
  const page = render(<Overlay host={host} />);
  const { settings } = new MockTransport();
  const overlay = (change: Partial<OverlaySettings>) =>
    act(() => on.settings({ ...settings, language: "en", overlay: { ...settings.overlay, duration_ms: 1000, ...change } }));
  return { log, page, overlay, push: (title: string) => act(() => on.toast(toast(title))), stage: () => page.container.querySelector(".uts, .ut-stage, [data-position]") };
}

describe("the overlay page", () => {
  const box = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 400, 80);
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = box;
  });

  it("listens before it says it is ready, and shows nothing by itself", async () => {
    const { log, page, overlay } = setup();
    await waitFor(() => expect(log).toEqual(["listen", "ready"]));
    overlay({});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(log).toEqual(["listen", "ready"]);
    expect(page.container.textContent).toBe("");
  });

  it("opens the window for a toast, moves it live and closes it after the last", async () => {
    const { log, page, overlay, push } = setup();
    await waitFor(() => expect(log).toContain("ready"));
    overlay({ position: "bottom-left" });
    push("First");
    push("Second");
    await waitFor(() => expect(log).toContain("show bottom-left 448x128"));
    await waitFor(() => expect(page.getAllByText("First").length).toBeGreaterThan(1), { timeout: 2000 });
    overlay({ position: "top-center" });
    expect(log.at(-1)).toBe("show top-center 448x128");
    expect(log).not.toContain("hide");
    await vi.waitFor(() => expect(log.at(-1)).toBe("hide"), { timeout: 8000 });
    expect(log.filter((entry) => entry === "hide")).toHaveLength(1);
    expect(page.container.textContent).toBe("");
  }, 12_000);

  it("tells when a sound starts, and only then", async () => {
    const { log, overlay, push } = setup();
    await waitFor(() => expect(log).toContain("ready"));
    overlay({ sound: false });
    push("Quiet");
    await vi.waitFor(() => expect(log.at(-1)).toBe("hide"), { timeout: 8000 });
    expect(log.join()).not.toContain("sounding");
    overlay({ sound: true });
    push("First");
    push("Second");
    await waitFor(() => expect(log).toContain("sounding true"), { timeout: 2000 });
    await vi.waitFor(() => expect(log.at(-1)).toBe("hide"), { timeout: 8000 });
    expect(log.filter((entry) => entry === "sounding true")).toHaveLength(2);
  }, 20_000);

  it("keeps the challenges in their corner, out of the way of a toast", async () => {
    const log: string[] = [];
    let on: Parameters<ChallengesHost["listen"]>[0];
    const host: ChallengesHost = {
      listen: async (handlers) => {
        on = handlers;
      },
      ready: () => void log.push("ready"),
      show: async (width, height, position) => void log.push(`show ${position} ${width}x${height}`),
      hide: () => void log.push("hide"),
    };
    const page = render(<ChallengeLayer host={host} />);
    await waitFor(() => expect(log).toEqual(["ready"]));
    const { settings } = new MockTransport();
    const set = (change: Partial<ChallengeSettings>) =>
      act(() => on.settings({ ...settings, language: "en", overlay: { ...settings.overlay, challenges: { ...settings.overlay.challenges, ...change } } }));
    const task = (id: number): Challenge => ({ id, title: `Task ${id}`, description: "", badge_url: "" });
    const news = (...ids: number[]) => act(() => on.challenges(ids.map(task)));
    const list = () => page.container.querySelector(".tray")?.textContent;

    set({});
    news(1);
    await waitFor(() => expect(list()).toBe("Task 1"), { timeout: 2000 });
    expect(log.at(-1)).toBe("show bottom-right 448x128");

    // In another corner it is none of its business; in its own it needs the room.
    act(() => on.toastArea({ position: "top-right", width: 448, height: 128 }));
    expect(log.at(-1)).toBe("show bottom-right 448x128");
    act(() => on.toastArea({ position: "bottom-right", width: 448, height: 128 }));
    expect(log.at(-1)).toBe("show bottom-right 448x220");
    act(() => on.toastArea(null));

    news();
    await waitFor(() => expect(log.at(-1)).toBe("hide"), { timeout: 2000 });
    expect(list()).toBe("");

    news(2);
    await waitFor(() => expect(list()).toBe("Task 2"), { timeout: 2000 });
    set({ enabled: false });
    await waitFor(() => expect(log.at(-1)).toBe("hide"), { timeout: 2000 });
  }, 12_000);
});
