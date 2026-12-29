import { setMotionPreference } from "@unlockd/ui";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// What jsdom does not have and every browser does.
window.matchMedia = ((query: string) => ({
  matches: !/light|reduce/.test(query), media: query, addEventListener() {}, removeEventListener() {},
})) as unknown as typeof window.matchMedia;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
// GSAP reads transforms back. Browsers compute a matrix; jsdom echoes what was written.
const compute = window.getComputedStyle.bind(window);
window.getComputedStyle = (element, pseudo) =>
  new Proxy(compute(element, pseudo), {
    get(style, key) {
      if (key === "transform") return "none";
      const value = Reflect.get(style, key) as unknown;
      return typeof value === "function" ? value.bind(style) : value;
    },
  });
Element.prototype.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};

setMotionPreference("reduced");
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
