import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { fade, snapshot, type Snapshot } from "./motion";
import { History, placeOf, type Entry, type Place, type Route, type Section } from "./routes";

/**
 * Moving around the window. What opens a game carries `data-opens` with a name of its own, and
 * the cover next to it `data-cover` with the same name. The cover travels into the page and,
 * coming back, lands on that same one, which also gets the focus.
 */
export class Nav {
  readonly history: History;
  /** What is on its way to the next page. The page takes it when it appears. */
  luggage: Snapshot | null = null;

  /** Where you were in the settings, which are too many to look for it again. */
  #section: Section = "account";

  constructor(start?: Route) {
    this.history = new History(start);
  }

  /** `cover` travels, if the next page has a place for it. */
  go = (route: Route, cover: Element | null = null): void => {
    const here = this.history.current.route;
    if (route.page === "settings") this.#section = route.section;
    if (placeOf(route) && here.page === route.page) {
      this.history.replace(route);
      document.querySelector(".page")?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    this.luggage = snapshot(cover);
    this.history.go(route, cover instanceof HTMLElement ? cover.dataset["cover"] ?? null : null);
  };

  /** From the rail. */
  visit = (place: Place): void => this.go(place === "settings" ? { page: place, section: this.#section } : { page: place });

  /** False when there is nowhere to go back to. */
  back = (): boolean => {
    this.luggage = snapshot(document.querySelector('[data-cover="page"]'));
    return this.history.back();
  };

  /** Another section of the same page. */
  replace = (route: Route): void => {
    if (route.page === "settings") this.#section = route.section;
    this.history.replace(route);
  };

  /** For a page whose subject is gone. */
  leave = (): void => {
    this.luggage = null;
    if (!this.history.back()) this.history.reset({ page: "library" });
  };
}

const NavContext = createContext<Nav | null>(null);
export const NavProvider = NavContext.Provider;

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error("useNav needs a NavProvider");
  return nav;
}

const EntryContext = createContext<Entry | null>(null);
export const EntryProvider = EntryContext.Provider;

/** Like `useState`, but the value is still there when you come back to this page. */
export function useKept<T>(name: string, initial: T): [T, (value: T) => void] {
  const entry = useContext(EntryContext);
  const [value, setValue] = useState<T>(() => (entry?.kept.has(name) ? (entry.kept.get(name) as T) : initial));
  return [
    value,
    (next) => {
      entry?.kept.set(name, next);
      setValue(next);
    },
  ];
}

/** Fades the element in whenever `key` changes, not the first time. */
export function useFade<E extends HTMLElement>(key: unknown): RefObject<E | null> {
  const element = useRef<E>(null);
  const last = useRef(key);
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    fade(element.current);
  }, [key]);
  return element;
}
