import { validateArt } from "@unlockd/ui";
import { describe, expect, it } from "vitest";
import { paintScene } from "../src/art/scene";

const NAMES = ["Lantern of Ossel", "Copper Canyon Rally", "Último Tren", "幻", "", "a", "Tidebreaker 3", ...Array.from({ length: 60 }, (_, i) => `Game ${i}`)];

describe("painted covers", () => {
  it("are valid pixel art for any name", () => {
    for (const name of NAMES) {
      for (const shape of ["cover", "wide"] as const) expect(validateArt(paintScene(name, shape)), name).toEqual([]);
    }
  });

  it("are always the same for a name, and rarely alike between names", () => {
    const draw = (name: string) => JSON.stringify(paintScene(name, "cover"));
    expect(draw("Moth Kingdom")).toBe(draw("Moth Kingdom"));
    expect(new Set(NAMES.map(draw)).size).toBe(NAMES.length);
  });
});
