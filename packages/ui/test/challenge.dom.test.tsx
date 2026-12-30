// @vitest-environment jsdom
import "./dom";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChallengeTray, cueLength, TOAST_THEMES, type Challenge } from "../src/index";

const challenge = (id: number): Challenge => ({ id, title: `Task ${id}`, description: `Do ${id}.`, badge_url: "" });
const titles = () => screen.getAllByRole("listitem").map((item) => item.textContent);

describe("the challenges in progress", () => {
  it.each(TOAST_THEMES)("say what they are in %s", (theme) => {
    const { rerender } = render(<ChallengeTray theme={theme} challenges={[challenge(1)]} detail="full" />);
    expect(screen.getByRole("list", { name: "Challenges in progress" }).textContent).toBe("Task 1Do 1.");
    rerender(<ChallengeTray theme={theme} challenges={[challenge(1)]} detail="title" />);
    expect(titles()).toEqual(["Task 1"]);
    // Only a picture to see, but not to hear.
    rerender(<ChallengeTray theme={theme} challenges={[challenge(1)]} detail="badge" />);
    expect(titles()).toEqual(["Task 1"]);
  });

  it("leave one by one, and tell when none is left", async () => {
    const onEmpty = vi.fn();
    const { rerender } = render(<ChallengeTray theme="unlockd" challenges={[challenge(1), challenge(2)]} onEmpty={onEmpty} />);
    rerender(<ChallengeTray theme="unlockd" challenges={[challenge(2)]} onEmpty={onEmpty} />);
    expect(titles()).toEqual(["Task 1", "Task 2"]);
    await waitFor(() => expect(titles()).toEqual(["Task 2"]));
    expect(onEmpty).not.toHaveBeenCalled();
    rerender(<ChallengeTray theme="unlockd" challenges={[]} onEmpty={onEmpty} />);
    await waitFor(() => expect(onEmpty).toHaveBeenCalledTimes(1));
    expect(screen.queryAllByRole("listitem")).toEqual([]);
  });

  it("stay when they come back while they leave", async () => {
    const onEmpty = vi.fn();
    const tray = (list: Challenge[]) => <ChallengeTray theme="dmg" challenges={list} onEmpty={onEmpty} />;
    const { rerender } = render(tray([challenge(1)]));
    rerender(tray([]));
    rerender(tray([challenge(1)]));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(titles()).toEqual(["Task 1"]);
    expect(onEmpty).not.toHaveBeenCalled();
  });

  it("never cover the game, however many there are", () => {
    render(<ChallengeTray theme="unlockd" lang="es" challenges={[1, 2, 3, 4, 5, 6].map(challenge)} />);
    expect(titles()).toEqual(["Task 1", "Task 2", "Task 3", "Task 4", "+2 más"]);
  });
});

it("knows how long every sound lasts", () => {
  for (const theme of TOAST_THEMES) expect(cueLength(theme)).toBeGreaterThan(0.5);
  expect(cueLength("completed")).toBeLessThan(4);
});
