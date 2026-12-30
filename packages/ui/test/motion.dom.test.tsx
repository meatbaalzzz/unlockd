// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { put } from "./dom";
import {
  CompletionCelebration, CountUp, Dialog, fade, IconButton, pop, RarityBadge, Reveal, setMotionPreference, slip, Swap, Tabs, Tooltip, travel,
} from "../src/index";

const box = () => document.body.appendChild(document.createElement("div"));
const opacity = (element: HTMLElement) => (element.style.opacity === "" ? 1 : Number(element.style.opacity));
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("gestures", () => {
  it.each([["fade", fade], ["pop", pop], ["slip", (t: Element, p: "in" | "out", o: object) => slip(t, p, "left", o)]] as const)(
    "%s comes in and leaves no style behind", async (_, gesture) => {
      const element = box();
      await new Promise<void>((onDone) => void gesture(element, "in", { onDone }));
      expect(element.getAttribute("style") ?? "").toBe("");
    });

  it("turns around from where it is", async () => {
    const element = box();
    fade(element, "out");
    await wait(60);
    const halfway = opacity(element);
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(1);
    const interrupted = vi.fn();
    fade(element, "in", { onDone: interrupted });
    expect(opacity(element)).toBeCloseTo(halfway, 1);
    await waitFor(() => expect(interrupted).toHaveBeenCalled());
    expect(opacity(element)).toBe(1);
  });

  it("only fades with reduced motion", async () => {
    setMotionPreference("reduced");
    const element = box();
    slip(element, "in", "left");
    await wait(40);
    expect(opacity(element)).toBeLessThan(1);
    expect(element.style.transform).not.toMatch(/translate\w*\((?!0(px)?[,)])/);
  });
});

describe("travel", () => {
  const ends = () => {
    const from = box();
    const to = box();
    put(from, 10, 10, 64);
    put(to, 300, 200, 160);
    return [from, to] as const;
  };
  const hidden = (element: Element) => element.hasAttribute("data-travelling");

  it("hides both ends behind one traveller and brings them back", async () => {
    const [from, to] = ends();
    const trip = travel(from, to)!;
    expect(hidden(from) && hidden(to)).toBe(true);
    expect(document.querySelectorAll("[data-traveller]")).toHaveLength(1);
    await trip.finished;
    expect(hidden(from) || hidden(to)).toBe(false);
    expect(document.querySelector("[data-traveller]")).toBeNull();
  });

  it("can be asked to go back halfway, or be cut short", async () => {
    const [from, to] = ends();
    const there = travel(from, to)!;
    const back = travel(to, from)!;
    await there.finished;
    expect(document.querySelectorAll("[data-traveller]")).toHaveLength(1);
    back.revert();
    await back.finished;
    expect(hidden(from) || hidden(to)).toBe(false);
  });

  it("never leaves the origin hidden when the destination disappears", async () => {
    const [from, to] = ends();
    const trip = travel(from, to)!;
    to.remove();
    put(to, 0, 0, 0);
    await trip.finished;
    expect(hidden(from)).toBe(false);
  });

  it("stays home without an end, or with reduced motion", () => {
    const [from, to] = ends();
    expect(travel(null, to)).toBeNull();
    setMotionPreference("reduced");
    expect(travel(from, to)).toBeNull();
    expect(hidden(from)).toBe(false);
  });
});

describe("Swap", () => {
  it("shows the new content at once and lets the old one go", async () => {
    const view = (id: string) => <StrictMode><Swap id={id}><p>{id}</p></Swap></StrictMode>;
    const { rerender } = render(view("one"));
    rerender(view("two"));
    expect(screen.getByText("two").closest("[inert]")).toBeNull();
    expect(screen.getByText("one").closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(screen.queryByText("one")).toBeNull());
  });

  it("keeps what is alive inside when you come back halfway", async () => {
    const view = (id: string) => <Swap id={id} from="right"><input aria-label={id} /></Swap>;
    const { rerender } = render(view("one"));
    const input = screen.getByLabelText("one");
    rerender(view("two"));
    rerender(view("one"));
    expect(screen.getByLabelText("one")).toBe(input);
    expect(input.closest("[inert]")).toBeNull();
    await waitFor(() => expect(screen.queryByLabelText("two")).toBeNull());
  });
});

describe("Reveal", () => {
  it("brings in a dozen, once per run", async () => {
    const list = <Reveal name="test-list" as="ul">{Array.from({ length: 20 }, (_, i) => <li key={i}>{i}</li>)}</Reveal>;
    const moving = () => screen.getAllByRole("listitem").filter((item) => item.style.opacity !== "").length;
    const { unmount } = render(<StrictMode>{list}</StrictMode>);
    expect(moving()).toBe(12);
    await waitFor(() => expect(moving()).toBe(0));
    unmount();
    render(list);
    expect(moving()).toBe(0);
  });
});

describe("CountUp", () => {
  it("counts for the eyes and always says the final number", async () => {
    render(<CountUp value={40} from={10} data-testid="n" />);
    const number = screen.getByTestId("n");
    expect(number.textContent).toBe("40");
    expect(number.dataset["shown"]).toBe("10");
    await waitFor(() => expect(number.dataset["shown"]).toBeUndefined());
  });
});

describe("Dialog", () => {
  function Host({ onClose = () => {} }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}><i id="origin" /></button>
        <Dialog open={open} onClose={() => { setOpen(false); onClose(); }} title="Badge" origin={() => document.getElementById("origin")}>
          {open ? <i data-travel="" ref={(e) => void (e && put(e, 300, 200, 160))} /> : null}
        </Dialog>
      </>
    );
  }

  it("carries the badge in and back, keeping its content until it is closed", async () => {
    render(<Host />);
    const origin = document.getElementById("origin")!;
    put(origin, 10, 10, 64);
    fireEvent.click(screen.getAllByRole("button", { hidden: true })[0]!);
    expect(origin.hasAttribute("data-travelling")).toBe(true);
    await waitFor(() => expect(origin.hasAttribute("data-travelling")).toBe(false));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(document.querySelector("[data-travel]")).not.toBeNull();
    expect(origin.hasAttribute("data-travelling")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(origin.hasAttribute("data-travelling")).toBe(false);
    expect(document.querySelector("[data-traveller]")).toBeNull();
  });

  it("sends back what it shows, not what is still leaving", async () => {
    const view = (id: string, open = true) => (
      <Dialog open={open} onClose={() => {}} title="Badge" origin={() => document.getElementById("home")}>
        <Swap id={id}><i data-travel="" data-testid={id} ref={(e) => void (e && put(e, 300, 200, 160))} /></Swap>
      </Dialog>
    );
    put(Object.assign(box(), { id: "home" }), 10, 10, 64);
    const { rerender } = render(view("one"));
    rerender(view("two"));
    rerender(view("two", false));
    const away = document.querySelectorAll<HTMLElement>("[data-travel][data-travelling]");
    expect([...away].map((element) => element.dataset["testid"])).toEqual(["two"]);
    document.getElementById("home")!.remove();
  });
});

describe("Tabs", () => {
  function Host() {
    const [tab, setTab] = useState<"a" | "b" | "c">("a");
    return (
      <Tabs label="Detail" value={tab} onValueChange={setTab} tabs={[{ value: "a", label: "A" }, { value: "b", label: "B", count: 3 }, { value: "c", label: "C" }]}>
        <p>panel {tab}</p>
      </Tabs>
    );
  }
  it("walks with the arrows and names its panel", () => {
    render(<Host />);
    const tab = (name: RegExp) => screen.getByRole("tab", { name });
    expect(tab(/^A/).tabIndex).toBe(0);
    expect(tab(/^B/).tabIndex).toBe(-1);
    fireEvent.keyDown(tab(/^A/), { key: "ArrowLeft" });
    expect(tab(/^C/).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab(/^C/));
    fireEvent.keyDown(tab(/^C/), { key: "Home" });
    fireEvent.click(tab(/^B/));
    expect(screen.getByRole("tabpanel", { name: /^B/ }).textContent).toContain("panel b");
  });
});

describe("Tooltip", () => {
  it("does not come in again when only its words change", async () => {
    const { rerender } = render(<Tooltip label={<b>1</b>}><button type="button">Fold</button></Tooltip>);
    fireEvent.pointerEnter(screen.getByRole("button"));
    await screen.findByRole("tooltip", { hidden: true });
    await wait(400);
    rerender(<Tooltip label={<b>2</b>}><button type="button">Fold</button></Tooltip>);
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip.textContent).toBe("2");
    expect(opacity(tip)).toBe(1);
  });

  // jsdom hides popovers and cannot open them.
  const shown = { hidden: true };
  it("waits for the pointer, describes the control and goes away", async () => {
    const pressed = vi.fn();
    render(<Tooltip label="Ctrl+B"><button type="button" onPointerDown={pressed}>Fold</button></Tooltip>);
    const button = screen.getByRole("button");
    fireEvent.pointerEnter(button);
    expect(screen.queryByRole("tooltip", shown)).toBeNull();
    expect((await screen.findByRole("tooltip", shown)).textContent).toBe("Ctrl+B");
    expect(button.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip", shown).id);
    fireEvent.pointerDown(button);
    expect(pressed).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("tooltip", shown)).toBeNull());
  });
  it("does not repeat the name of an icon button", async () => {
    render(<IconButton label="Search" icon={<i />} />);
    const button = screen.getByRole("button", { name: "Search" });
    fireEvent.pointerEnter(button);
    await waitFor(() => expect(document.querySelector(".u-tooltip")).not.toBeNull());
    expect(button.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("RarityBadge", () => {
  it("closes its frame only when the unlock has settled", async () => {
    const { container } = render(<RarityBadge tier="legendary" id="warp" play />);
    const badge = container.firstElementChild!;
    expect(badge.hasAttribute("data-locked")).toBe(true);
    await waitFor(() => expect(badge.hasAttribute("data-locked")).toBe(false), { timeout: 3000 });
  });
});

describe("CompletionCelebration", () => {
  const show = (onDone: () => void) =>
    render(<StrictMode><CompletionCelebration art={<i />} title="Set completed" detail="Quarry" count={96} badges={["/a.png"]} onDone={onDone} /></StrictMode>);

  it("announces itself, keeps the focus where it was and ends once in under 3 s", async () => {
    const onDone = vi.fn();
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    show(onDone);
    expect(screen.getByRole("status").textContent).toBe("Set completed. Quarry");
    expect(document.activeElement).toBe(field);
    await wait(1500);
    expect(onDone).not.toHaveBeenCalled();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });

  it.each(["pointerDown", "keyDown"] as const)("ends on %s without swallowing it", async (event) => {
    const onDone = vi.fn();
    const control = document.body.appendChild(document.createElement("button"));
    const used = vi.fn();
    control.addEventListener(event.toLowerCase(), used);
    show(onDone);
    fireEvent[event](control);
    fireEvent[event](control);
    expect(used).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(onDone).toHaveBeenCalled(), { timeout: 400 });
    await wait(200);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
