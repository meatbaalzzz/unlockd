import { describe, expect, it, vi } from "vitest";
import { holdFor, PlayQueue } from "../src/toast/queue";

describe("PlayQueue", () => {
  it("plays in order, one at a time", () => {
    const queue = new PlayQueue<string>();
    queue.push("a");
    queue.push("b");
    queue.push("c");
    expect([queue.current, queue.waiting]).toEqual(["a", 2]);
    queue.finish("a");
    expect(queue.current).toBe("b");
    queue.finish("b");
    queue.finish("c");
    expect([queue.current, queue.waiting]).toEqual([null, 0]);
  });

  it("ignores a finish for something that is not on screen", () => {
    const queue = new PlayQueue<string>();
    queue.push("a");
    queue.push("b");
    queue.finish("b");
    queue.finish("a");
    queue.finish("a");
    expect(queue.current).toBe("b");
  });

  it("drops the oldest waiting item past the limit, never the current one", () => {
    const queue = new PlayQueue<number>(2);
    for (const n of [1, 2, 3, 4]) queue.push(n);
    expect(queue.current).toBe(1);
    queue.finish(1);
    expect(queue.current).toBe(3);
  });

  it("clears and starts again", () => {
    const queue = new PlayQueue<string>();
    queue.push("a");
    queue.push("b");
    queue.clear();
    expect([queue.current, queue.waiting]).toEqual([null, 0]);
    queue.push("c");
    expect(queue.current).toBe("c");
  });

  it("notifies until unsubscribed", () => {
    const queue = new PlayQueue<string>();
    const listener = vi.fn();
    const off = queue.subscribe(listener);
    queue.push("a");
    queue.finish("nope");
    queue.finish("a");
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    queue.push("b");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("holdFor", () => {
  it("is the full time when nothing waits", () => expect(holdFor(5000, 0)).toBe(5000));
  it("shortens as the queue grows", () => {
    expect(holdFor(5000, 1)).toBe(3000);
    expect(holdFor(5000, 5)).toBe(2000);
  });
  it("never drops below 1.6 s, nor above what was asked", () => {
    expect(holdFor(2000, 9)).toBe(1600);
    expect(holdFor(1000, 9)).toBe(1000);
  });
});
