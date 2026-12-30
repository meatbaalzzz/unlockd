import { readdirSync, readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TierLabel, tierLabel, tierOf, TIERS } from "../src/index";
import { drawings } from "../src/rarity/drawings";
import { toSvg, validateArt } from "../src/badges/pixels";

describe("tierOf", () => {
  it.each([
    [100, "common"], [50, "common"], [49.99, "uncommon"], [20, "uncommon"], [19.99, "rare"], [5, "rare"],
    [4.99, "epic"], [1, "epic"], [0.99, "legendary"], [0, "legendary"],
  ] as const)("%s %% of players is %s", (rarity, tier) => expect(tierOf(rarity)).toBe(tier));

  it("does not guess when nobody knows", () => {
    expect(tierOf(null)).toBeNull();
    expect(tierOf(Number.NaN)).toBeNull();
  });
});

describe("TierLabel", () => {
  it("writes the tier, and how many have it in the reader's notation", () => {
    expect(renderToString(<TierLabel tier="rare" />)).toContain("Rare");
    const es = renderToString(<TierLabel tier="legendary" lang="es" rarity={0.42} />);
    expect(es).toContain("Legendario");
    expect(es).toMatch(/0,42\s?%/);
  });
  it("says nothing without a tier", () => expect(renderToString(<TierLabel tier={null} />)).toBe(""));
  it("has a word for every tier in both languages", () => {
    for (const lang of ["en", "es"] as const) expect(new Set(TIERS.map((t) => tierLabel(t, lang))).size).toBe(5);
  });
});

describe("drawings", () => {
  it.each(Object.entries(drawings))("%s is sound, and its file is up to date", (name, art) => {
    expect(validateArt(art)).toEqual([]);
    const file = readFileSync(new URL(`../src/rarity/art/${name}.svg`, import.meta.url), "utf8");
    expect(file.trim(), "run npm run drawings").toBe(toSvg(art, 8));
  });
  it.each(Object.entries(drawings).filter(([name]) => /^(frame|mount)/.test(name)))("%s turns the corner the same both ways", (_, { rows }) => {
    expect(rows.map((_, x) => rows.map((row) => row[x]).join(""))).toEqual(rows);
  });
  it("leaves no stale files", () => {
    const files = readdirSync(new URL("../src/rarity/art", import.meta.url));
    expect(files.sort()).toEqual(Object.keys(drawings).map((n) => `${n}.svg`).sort());
  });
});
