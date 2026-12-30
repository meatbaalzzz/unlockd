import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");

function tokens(appearance: string): Record<string, string> {
  const block = css.slice(css.indexOf(`[data-appearance="${appearance}"]`));
  const body = block.slice(block.indexOf("{") + 1, block.indexOf("}"));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["bg", "panel", "raised"];
const TEXT = ["text", "muted", "danger", "gold-text", "live-text", "standby-text",
  "tier-common", "tier-uncommon", "tier-rare", "tier-epic", "tier-legendary"];
const FILLS = ["signal", "edge", "live", "standby", "gold", "danger"];

describe.each(["graphite", "bone"])("%s", (appearance) => {
  const t = tokens(appearance);
  const ratio = (a: string, b: string) => contrast(t[a]!, t[b]!);

  it.each(TEXT.flatMap((ink) => SURFACES.map((surface) => [ink, surface] as const)))("%s on %s is AA for text", (ink, surface) => {
    expect(ratio(ink, surface)).toBeGreaterThanOrEqual(4.5);
  });
  it("text on signal is AA", () => {
    expect(ratio("on-signal", "signal")).toBeGreaterThanOrEqual(4.5);
  });
  it.each(FILLS.flatMap((fill) => SURFACES.map((surface) => [fill, surface] as const)))("%s stands out 3:1 from %s", (fill, surface) => {
    expect(ratio(fill, surface)).toBeGreaterThanOrEqual(3);
  });
});
