/** Plays items one after another. No timers and no DOM, so it can be tested on its own. */
export class PlayQueue<T> {
  #waiting: T[] = [];
  #current: T | null = null;
  #listeners = new Set<() => void>();
  readonly #limit: number;

  /** Past `limit` waiting items the oldest waiting one is dropped, never the one on screen. */
  constructor(limit = 20) {
    this.#limit = Math.max(1, limit);
  }

  get current(): T | null {
    return this.#current;
  }

  get waiting(): number {
    return this.#waiting.length;
  }

  push(item: T): void {
    if (this.#current === null) {
      this.#current = item;
    } else {
      this.#waiting.push(item);
      if (this.#waiting.length > this.#limit) this.#waiting.shift();
    }
    this.#emit();
  }

  /** Call when `item` has left the screen. Stale calls are ignored, so calling twice is safe. */
  finish(item: T): void {
    if (this.#current !== item) return;
    this.#current = this.#waiting.shift() ?? null;
    this.#emit();
  }

  clear(): void {
    if (this.#current === null && this.#waiting.length === 0) return;
    this.#waiting = [];
    this.#current = null;
    this.#emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** How long a toast stays when others are behind it: full time alone, never under 1.6 s. */
export function holdFor(durationMs: number, waiting: number): number {
  if (waiting <= 0) return durationMs;
  const share = waiting >= 3 ? 0.4 : 0.6;
  return Math.min(durationMs, Math.max(1600, Math.round(durationMs * share)));
}
