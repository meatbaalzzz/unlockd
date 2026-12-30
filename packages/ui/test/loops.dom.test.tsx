// @vitest-environment jsdom
import "./dom";
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Sparkles } from "../src/index";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("sparkles rest while another window is active", () => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly tell: (entries: unknown[]) => void) {}
    observe(target: Element) { this.tell([{ target, isIntersecting: true }]); }
    unobserve() {}
    disconnect() {}
  });
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { container, unmount } = render(<Sparkles />);
  const live = () => container.querySelector(".u-sparkles")!.hasAttribute("data-live");
  expect(live()).toBe(true);

  focus.mockReturnValue(false);
  act(() => void dispatchEvent(new Event("blur")));
  expect(live()).toBe(false);

  focus.mockReturnValue(true);
  act(() => void dispatchEvent(new Event("focus")));
  expect(live()).toBe(true);
  unmount();
});
