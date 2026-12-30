import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { setMotionPreference } from "../src/index";

/** What browsers have and jsdom does not. Motion runs in full unless a test asks otherwise. */
window.matchMedia = ((query: string) => ({
  matches: !query.includes("reduce"), media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})) as unknown as typeof window.matchMedia;
const compute = window.getComputedStyle.bind(window);
window.getComputedStyle = (element, pseudo) =>
  new Proxy(compute(element, pseudo), {
    get(style, key) {
      if (key === "transform") return "none";
      const value = Reflect.get(style, key) as unknown;
      return typeof value === "function" ? value.bind(style) : value;
    },
  });
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

/** Gives an element a place on screen. */
export function put(element: Element, left: number, top: number, size: number): void {
  element.getBoundingClientRect = () => new DOMRect(left, top, size, size);
}
globalThis.DOMRect ??= class {
  constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
  get left() { return this.x; }
  get top() { return this.y; }
  get right() { return this.x + this.width; }
  get bottom() { return this.y + this.height; }
} as unknown as typeof DOMRect;

beforeEach(() => setMotionPreference("system"));
afterEach(cleanup);
