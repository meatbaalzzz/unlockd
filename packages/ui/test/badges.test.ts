import { describe, expect, it } from "vitest";
import { BADGES, getBadge } from "../src/badges/data";
import { toDataUri, toGrey, toPaths, validateArt } from "../src/badges/pixels";
import { MARK } from "../src/brand/mark";
import { getScene } from "../src/scene/GameScene";
import { WINDOW_FRAME } from "../src/toast/themes/super16";

describe("badge data", () => {
  it("has at least 24 badges with unique ids", () => {
    expect(BADGES.length).toBeGreaterThanOrEqual(24);
    expect(new Set(BADGES.map((b) => b.id)).size).toBe(BADGES.length);
  });

  it.each(BADGES.map((b) => [b.id, b] as const))("%s is a square grid using only its palette", (_, badge) => {
    expect(validateArt(badge, true)).toEqual([]);
    expect(badge.rows.length).toBeGreaterThanOrEqual(16);
    expect(Object.keys(badge.palette).length).toBeGreaterThanOrEqual(3);
    for (const colour of Object.values(badge.palette)) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(BADGES.map((b) => [b.id, b] as const))("%s has text in both languages that fits a toast", (_, badge) => {
    for (const text of [badge.en, badge.es]) {
      expect(text.title.length).toBeGreaterThan(0);
      expect(text.title.length).toBeLessThanOrEqual(36);
      expect(text.description.length).toBeLessThanOrEqual(64);
      expect(text.title + text.description).not.toMatch(/[!¡]/);
    }
    expect(badge.en.title).not.toBe(badge.es.title === "Canal 3" ? "" : badge.es.title);
  });

  it("looks up by id", () => {
    expect(getBadge("warp").id).toBe("warp");
    expect(() => getBadge("nope" as never)).toThrow(/nope/);
  });
});

describe("other drawings", () => {
  it.each([["mark", MARK], ["window", WINDOW_FRAME]] as const)("%s is square and sound", (_, art) => {
    expect(validateArt(art, true)).toEqual([]);
  });
  it.each(["dusk", "noon"] as const)("scene %s is sound", (name) => {
    expect(validateArt(getScene(name))).toEqual([]);
  });
});

describe("pixels", () => {
  const art = { rows: ["aab", "a b", "bbb"], palette: { a: "#ff0000", b: "#00ff00" } };
  it("merges runs per colour and leaves blanks empty", () => {
    expect(toPaths(art)).toEqual([
      { fill: "#ff0000", d: "M0 0h2v1h-2zM0 1h1v1h-1z" },
      { fill: "#00ff00", d: "M2 0h1v1h-1zM2 1h1v1h-1zM0 2h3v1h-3z" },
    ]);
  });
  it("reports every kind of problem", () => {
    const bad = { rows: ["ab", "a"], palette: { a: "#000000", z: "#ffffff" } };
    expect(validateArt(bad, true)).toHaveLength(3);
    expect(validateArt({ rows: ["aa"], palette: { a: "#000000" } }, true)).toEqual(["not square: 2x1"]);
  });
  it("greys keep the order of brightness", () => {
    const value = (hex: string) => Number.parseInt(toGrey(hex).slice(1, 3), 16);
    expect(value("#000000")).toBeLessThan(value("#8e1f3a"));
    expect(value("#8e1f3a")).toBeLessThan(value("#ffffff"));
  });
  it("makes a data URI usable as an image", () => {
    expect(toDataUri(MARK)).toMatch(/^data:image\/svg\+xml,%3Csvg/);
  });
});
