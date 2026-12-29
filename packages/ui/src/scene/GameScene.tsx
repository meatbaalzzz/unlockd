import { memo } from "react";
import type { PixelArt } from "../badges/pixels";
import { PixelSvg } from "../badges/PixelSvg";

export type SceneName = "dusk" | "noon";

const W = 160;
const H = 90;

const PALETTES: Record<SceneName, Record<string, string>> = {
  dusk: {
    a: "#0f1028", b: "#1b1a3e", c: "#2f2655", d: "#553163", e: "#8b4069", f: "#cf6a62",
    s: "#ffe9b8", m: "#231d47", n: "#17142f", g: "#0d1a24", h: "#1d3a3a", t: "#101723",
    k: "#090b14", w: "#24435c", v: "#4f86a0", l: "#ffc95e", r: "#d6434b", x: "#f3f0e2",
  },
  noon: {
    a: "#3f9fe8", b: "#5bb4f0", c: "#7cc9f6", d: "#a3ddf9", e: "#c9eefb", f: "#e9f9fb",
    s: "#ffffff", m: "#7fb6cf", n: "#5a9a6c", g: "#58c24a", h: "#a6ea57", t: "#c77d43",
    k: "#6b3b28", w: "#2f8fd6", v: "#d5f6ff", l: "#ffd23c", r: "#f2503f", x: "#fffdf2",
  },
};

/** A small landscape painted by arithmetic: sky bands, two ridges, a run of platforms, a HUD. */
function paint(name: SceneName): PixelArt {
  const grid: string[][] = Array.from({ length: H }, () => new Array<string>(W).fill("a"));
  const put = (x: number, y: number, key: string) => {
    const row = grid[y];
    if (row && x >= 0 && x < W) row[x] = key;
  };
  const rect = (x: number, y: number, w: number, h: number, key: string) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, key);
  };

  "abcdef".split("").forEach((key, band) => {
    const top = band * 11;
    rect(0, top, W, H - top, key);
    if (band > 0) for (let x = band % 2; x < W; x += 2) put(x, top - 1, key);
  });

  if (name === "dusk") {
    for (let i = 0; i < 46; i++) put((i * 67 + 13) % W, (i * 29) % 30, i % 4 ? "d" : "s");
    disc(112, 44, 13, "s");
  } else {
    disc(24, 16, 8, "l");
    for (const [x, y, w] of [[44, 14, 26], [92, 8, 20], [122, 24, 30], [6, 34, 22], [74, 30, 18]] as const) {
      rect(x, y, w, 4, "s");
      rect(x + 4, y - 3, w - 11, 3, "s");
      rect(x + 7, y - 5, Math.max(4, w - 18), 2, "s");
      rect(x + 2, y + 4, w - 5, 1, "d");
    }
  }
  function disc(cx: number, cy: number, r: number, key: string) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) put(cx + x, cy + y, key);
  }

  const ridge = (base: number, a: number, b: number, key: string) => {
    for (let x = 0; x < W; x++) {
      const top = Math.round(base - Math.abs(Math.sin(x * a) * 14) - Math.abs(Math.sin(x * b + 1.7) * 7));
      rect(x, top, 1, H - top, key);
    }
  };
  ridge(62, 0.041, 0.13, "m");
  ridge(72, 0.063, 0.21, "n");

  const ground = (x: number, y: number, w: number) => {
    rect(x, y, w, H - y, "t");
    rect(x, y, w, 3, "g");
    for (let i = x; i < x + w; i++) {
      if (i % 3 !== 0) put(i, y, "h");
      if (i % 5 === 2) put(i, y + 3, "g");
      for (let j = y + 5; j < H; j++) if ((i * 7 + j * 13) % 29 === 0 || ((j - y) % 6 === 5 && (i + j) % 11 < 7)) put(i, j, "k");
    }
  };
  ground(0, 74, 58);
  rect(58, 82, 34, 8, "w");
  for (let x = 58; x < 92; x += 5) rect(x, 82, 3, 1, "v");
  ground(92, 70, 68);
  ground(126, 60, 34);

  const platform = (x: number, y: number, w: number) => {
    rect(x, y, w, 2, "g");
    rect(x, y + 2, w, 3, "t");
    for (let i = x; i < x + w; i += 2) put(i, y, "h");
    rect(x, y + 5, w, 1, "k");
  };
  platform(62, 62, 12);
  platform(78, 52, 10);
  for (const [x, y] of [[65, 55], [70, 55], [81, 45], [102, 62], [108, 62], [114, 62]] as const) {
    rect(x, y, 3, 4, "l");
    put(x, y, "x");
  }

  // Someone small, mid-jump, with a red scarf.
  rect(47, 60, 6, 5, "x");
  rect(50, 62, 1, 2, "k");
  rect(52, 62, 1, 2, "k");
  rect(43, 65, 5, 2, "r");
  rect(47, 65, 6, 2, "r");
  rect(47, 67, 6, 4, "k");
  rect(45, 70, 3, 2, "k");
  rect(52, 69, 3, 2, "k");

  // Four hearts, one gone, and a coin count drawn as bars.
  for (let i = 0; i < 4; i++) {
    const x = 6 + i * 9;
    const key = i === 3 ? "k" : "r";
    rect(x, 6, 3, 3, key);
    rect(x + 4, 6, 3, 3, key);
    rect(x, 8, 7, 2, key);
    rect(x + 1, 10, 5, 1, key);
    rect(x + 2, 11, 3, 1, key);
    put(x + 3, 12, key);
    if (i < 3) put(x + 1, 7, "x");
  }

  const rows = grid.map((row) => row.join(""));
  const used = new Set(rows.join(""));
  const palette = Object.fromEntries(Object.entries(PALETTES[name]).filter(([key]) => used.has(key)));
  return { rows, palette };
}

const painted = new Map<SceneName, PixelArt>();

export function getScene(name: SceneName): PixelArt {
  const hit = painted.get(name);
  if (hit) return hit;
  const scene = paint(name);
  painted.set(name, scene);
  return scene;
}

/** An original 16:9 game frame to preview toasts on. Fills its container, crops like `cover`. */
export const GameScene = memo(function GameScene({ scene = "dusk", className }: { scene?: SceneName; className?: string }) {
  return (
    <PixelSvg
      art={getScene(scene)}
      preserveAspectRatio="xMidYMid slice"
      className={className}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    />
  );
});
