// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { gsap } from "gsap";
import { createRef, StrictMode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  setMotionPreference, ToastStage, TOAST_THEMES, UnlockToast, type Toast, type ToastStageHandle, type UnlockToastHandle,
} from "../src/index";

const toast = (title: string): Toast => ({
  kind: "achievement", title, description: "Did it.", points: 10, badge_url: null, game: null,
});

let reduce = false;
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("motion: reduce") ? reduce : true,
    media: query,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  })) as unknown as typeof window.matchMedia;
  // Browsers compute transforms to a matrix, jsdom echoes what was written, and GSAP reads it.
  const compute = window.getComputedStyle.bind(window);
  window.getComputedStyle = (element, pseudo) =>
    new Proxy(compute(element, pseudo), {
      get(style, key) {
        if (key === "transform") return "none";
        const value = Reflect.get(style, key) as unknown;
        return typeof value === "function" ? value.bind(style) : value;
      },
    });
});
afterEach(() => {
  cleanup();
  reduce = false;
  setMotionPreference("system");
});

const same = (html: string) => html.replaceAll(' style=""', "").replace(/(<path)[^>]*/g, "$1");

/** Jumps the running timeline to its end without waiting for it. */
const finish = (handle: UnlockToastHandle) => act(async () => void handle.timeline()?.progress(1));

describe.each(TOAST_THEMES)("%s", (theme) => {
  it("plays, resolves, calls onDone once and ends hidden", async () => {
    const ref = createRef<UnlockToastHandle>();
    const onDone = vi.fn();
    const { container } = render(<UnlockToast ref={ref} theme={theme} toast={toast("A")} onDone={onDone} durationMs={2000} />);
    const run = ref.current!.play();
    expect(ref.current!.timeline()!.duration()).toBeGreaterThan(2);
    await finish(ref.current!);
    await expect(run).resolves.toBe("finished");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect((container.firstElementChild as HTMLElement).style.visibility).toBe("hidden");
  });

  it("is interrupted by a replay and still finishes", async () => {
    const ref = createRef<UnlockToastHandle>();
    const onDone = vi.fn();
    render(<UnlockToast ref={ref} theme={theme} toast={toast("A")} onDone={onDone} />);
    const first = ref.current!.play();
    ref.current!.timeline()!.time(0.5);
    const second = ref.current!.play();
    await expect(first).resolves.toBe("interrupted");
    await finish(ref.current!);
    await expect(second).resolves.toBe("finished");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("returns to the resting pose when stopped, whatever the moment", async () => {
    const ref = createRef<UnlockToastHandle>();
    const { container } = render(<UnlockToast ref={ref} theme={theme} toast={toast("A")} />);
    const rest = container.innerHTML;
    for (const at of [0.01, 0.4, 1.1, 5]) {
      const run = ref.current!.play();
      ref.current!.timeline()!.time(at);
      ref.current!.stop();
      await expect(run).resolves.toBe("interrupted");
      // GSAP may leave an empty style attribute behind; nothing else may differ.
      expect(same(container.innerHTML)).toBe(same(rest));
    }
  });

  it("survives unmounting halfway", async () => {
    const ref = createRef<UnlockToastHandle>();
    const { unmount } = render(<UnlockToast ref={ref} theme={theme} toast={toast("A")} />);
    const run = ref.current!.play();
    unmount();
    await expect(run).resolves.toBe("interrupted");
  });
});

describe("motion", () => {
  it("uses short fades when the system asks for less motion", () => {
    reduce = true;
    const ref = createRef<UnlockToastHandle>();
    render(<UnlockToast ref={ref} theme="cart64" toast={toast("A")} durationMs={2000} />);
    void ref.current!.play();
    expect(ref.current!.timeline()!.duration()).toBeCloseTo(2.24, 2);
  });

  it("obeys the override", () => {
    setMotionPreference("reduced");
    const ref = createRef<UnlockToastHandle>();
    render(<UnlockToast ref={ref} theme="arcade" toast={toast("A")} durationMs={2000} />);
    void ref.current!.play();
    expect(ref.current!.timeline()!.duration()).toBeCloseTo(2.24, 2);
  });
});

describe("ToastStage", () => {
  const skip = () =>
    act(async () => {
      for (const tween of gsap.globalTimeline.getChildren(false, false, true)) tween.progress(1);
    });

  it("queues, announces each one, and reports when it is empty", async () => {
    const ref = createRef<ToastStageHandle>();
    const active = vi.fn();
    render(
      <StrictMode>
        <ToastStage ref={ref} position="bottom-right" theme="unlockd" onActiveChange={active} />
      </StrictMode>,
    );
    act(() => {
      ref.current!.push(toast("First"));
      ref.current!.push(toast("Second"));
    });
    expect(screen.getByRole("status").textContent).toContain("First");
    expect(document.querySelectorAll(".ut")).toHaveLength(1);
    await skip();
    expect(screen.getByRole("status").textContent).toContain("Second");
    await skip();
    expect(document.querySelectorAll(".ut")).toHaveLength(0);
    expect(active.mock.calls).toEqual([[true], [false]]);
  });

  it("keeps the theme of the toast on screen when settings change", () => {
    const ref = createRef<ToastStageHandle>();
    const stage = (theme: "dmg" | "arcade") => <ToastStage ref={ref} position="top-left" theme={theme} />;
    const { rerender } = render(stage("dmg"));
    act(() => ref.current!.push(toast("First")));
    rerender(stage("arcade"));
    expect(document.querySelector(".ut")!.getAttribute("data-theme")).toBe("dmg");
    act(() => ref.current!.clear());
    act(() => ref.current!.push(toast("Second")));
    expect(document.querySelector(".ut")!.getAttribute("data-theme")).toBe("arcade");
  });
});
