import type { PixelArt } from "@unlockd/ui";

/**
 * Original pixel scenes for games that bring no art of their own. The same name always gives
 * the same picture, on any computer.
 */

type Palette = readonly [sky0: string, sky1: string, sky2: string, sky3: string, light: string, far: string, near: string, ink: string, accent: string];

const PALETTES: readonly Palette[] = [
  ["#141a3a", "#2b2c62", "#6a3b74", "#c8586a", "#ffd9a0", "#3a2857", "#1f1a3d", "#0f1024", "#ffb63d"],
  ["#0d3b46", "#17635f", "#3f9a77", "#a9cf7a", "#fff1b8", "#1a5a52", "#0f3b3f", "#08242b", "#ff6b3d"],
  ["#7a2436", "#b63a3a", "#e36f3c", "#f6b35a", "#fff0c4", "#8c2b3a", "#5a1b30", "#2a0f20", "#53b8ea"],
  ["#c9d8d3", "#e3dfc8", "#f0cfa0", "#e79a72", "#fffaf0", "#8aa39c", "#46605f", "#26393f", "#dc3b3f"],
  ["#1b2f5e", "#2f62a8", "#5aa5d8", "#bfe3ea", "#ffffff", "#3f7f9a", "#285a6b", "#122c3e", "#f2503f"],
  ["#1a1a1f", "#2f2e36", "#54505a", "#8d8583", "#e8dcc6", "#3b3941", "#26252c", "#101014", "#ff6b3d"],
  ["#3b2c1f", "#6b4a2b", "#a8763c", "#dcb060", "#fbe8b0", "#7a5330", "#4a3220", "#21160f", "#2e9a5c"],
  ["#23104a", "#4a1f73", "#8b3f8e", "#e07aa0", "#ffe3d2", "#3f2165", "#28144a", "#130a28", "#53d8c8"],
  ["#0a2233", "#0f3d52", "#1b6a7a", "#4fa79a", "#d8f0c0", "#12495a", "#0b2f40", "#061824", "#ffb63d"],
  ["#40502c", "#6d7f3a", "#a5ad52", "#dcd48a", "#fbf6d0", "#566a34", "#364626", "#1a2415", "#dc3b3f"],
];

const KEYS = "abcdefghi";

/** FNV-1a, then mulberry32. */
export function seeded(text: string): () => number {
  let hash = 0x811c9dc5;
  for (const char of text.trim().toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  return () => {
    hash = (hash + 0x6d2b79f5) | 0;
    let t = Math.imul(hash ^ (hash >>> 15), 1 | hash);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Canvas {
  readonly grid: string[][];
  readonly w: number;
  readonly h: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.grid = Array.from({ length: h }, () => new Array<string>(w).fill("a"));
  }

  put(x: number, y: number, key: string): void {
    const row = this.grid[y];
    if (row && x >= 0 && x < this.w) row[x] = key;
  }

  rect(x: number, y: number, w: number, h: number, key: string): void {
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = x; i < x + w; i++) this.put(i, j, key);
  }

  disc(cx: number, cy: number, r: number, key: string | ((x: number, y: number) => string | null)): void {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y > r * r + r * 0.6) continue;
        const paint = typeof key === "string" ? key : key(x, y);
        if (paint) this.put(cx + x, cy + y, paint);
      }
    }
  }

  /** Bands from the top down, each edge broken by one dithered row. */
  sky(horizon: number, keys = "abcd"): void {
    const step = Math.ceil(horizon / keys.length);
    [...keys].forEach((key, i) => {
      this.rect(0, i * step, this.w, this.h, key);
      if (i > 0) for (let x = i % 2; x < this.w; x += 2) this.put(x, i * step - 1, key);
    });
  }

  ridge(base: number, height: number, random: () => number, key: string): void {
    const a = 0.03 + random() * 0.05;
    const b = 0.11 + random() * 0.12;
    const p = random() * 9;
    for (let x = 0; x < this.w; x++) {
      const lift = Math.abs(Math.sin(x * a + p)) * height + Math.abs(Math.sin(x * b + p * 2)) * height * 0.35;
      this.rect(x, Math.round(base - lift), 1, this.h, key);
    }
  }
}

type Painter = (c: Canvas, random: () => number) => void;

const between = (random: () => number, low: number, high: number) => Math.floor(low + random() * (high - low + 1));

const valley: Painter = (c, random) => {
  const horizon = Math.round(c.h * 0.62);
  c.sky(horizon);
  c.disc(between(random, c.w * 0.25, c.w * 0.75), Math.round(c.h * 0.34), Math.round(Math.min(c.w, c.h) * 0.17), "e");
  c.ridge(horizon, c.h * 0.16, random, "f");
  c.ridge(horizon + c.h * 0.12, c.h * 0.14, random, "g");
  const water = Math.round(c.h * 0.8);
  c.rect(0, water, c.w, c.h, "h");
  for (let y = water + 1; y < c.h; y += 2) {
    for (let i = 0; i < 4; i++) c.rect(between(random, 0, c.w), y, between(random, 2, 7), 1, i ? "g" : "d");
  }
};

const tower: Painter = (c, random) => {
  c.sky(c.h);
  for (let i = 0; i < c.w * 0.7; i++) c.put(between(random, 0, c.w), between(random, 0, c.h * 0.5), i % 3 ? "c" : "e");
  const side = random() < 0.5 ? 0.28 : 0.72;
  const r = Math.round(Math.min(c.w, c.h) * 0.2);
  c.disc(Math.round(c.w * side), Math.round(c.h * 0.26), r, (x, y) => ((x * 3 + y * 5) % 23 === 7 && x > 0 ? "d" : "e"));
  c.ridge(c.h * 0.86, c.h * 0.12, random, "f");
  const x = Math.round(c.w * (1 - side)) - 6;
  const top = Math.round(c.h * 0.24);
  c.rect(x, top + 6, 13, c.h, "h");
  for (let i = 0; i < 4; i++) c.rect(x - 1 + i * 4, top + 3, 3, 4, "h");
  c.rect(x + 5, top - 7, 3, 11, "h");
  c.rect(x + 8, top - 7, 5, 3, "i");
  c.rect(x - 8, Math.round(c.h * 0.55), 9, c.h, "h");
  c.rect(x + 12, Math.round(c.h * 0.62), 9, c.h, "h");
  for (let y = top + 12; y < c.h * 0.85; y += 7) if (random() < 0.75) c.rect(x + between(random, 2, 8), y, 2, 3, "i");
  c.ridge(c.h * 0.97, c.h * 0.08, random, "g");
};

const orbit: Painter = (c, random) => {
  c.rect(0, 0, c.w, c.h, "h");
  for (let i = 0; i < (c.w * c.h) / 45; i++) c.put(between(random, 0, c.w), between(random, 0, c.h), i % 5 ? "f" : "e");
  const r = Math.round(Math.min(c.w, c.h) * 0.36);
  const cx = Math.round(c.w * (0.3 + random() * 0.4));
  const cy = Math.round(c.h * 0.46);
  const bands = "abcdcbd";
  c.disc(cx, cy, r, (x, y) => {
    const shade = (x + r) / (2 * r) + (y + r) / (3 * r) > 1.18 + ((x + y) & 1) * 0.05;
    return shade ? "g" : bands[Math.floor(((y + r + Math.sin(x * 0.3) * 1.5) / (2 * r + 1)) * bands.length)] ?? "b";
  });
  for (let x = -Math.round(r * 1.6); x <= r * 1.6; x++) {
    const y = Math.round(x * -0.28);
    const front = Math.round(Math.sqrt(Math.max(0, 1 - (x / (r * 1.6)) ** 2)) * r * 0.22);
    c.rect(cx + x, cy + y + front, 1, 2, "e");
    if (Math.abs(x) > r * 0.94) c.rect(cx + x, cy + y - front, 1, 1, "c");
  }
  c.disc(Math.round(c.w * 0.82), Math.round(c.h * 0.14), 3, "i");
};

const road: Painter = (c, random) => {
  const horizon = Math.round(c.h * 0.48);
  c.sky(horizon);
  c.disc(Math.round(c.w * 0.5), horizon - 3, Math.round(Math.min(c.w, c.h) * 0.24), (_x, y) => (y > -4 && y % 4 === 0 ? null : "e"));
  c.ridge(horizon + 1, c.h * 0.07, random, "f");
  const bend = (random() - 0.5) * 1.4;
  for (let y = horizon; y < c.h; y++) {
    const near = (y - horizon) / (c.h - horizon);
    const stripe = Math.floor(9 / (near + 0.12)) % 2 === 0;
    const middle = c.w / 2 + bend * (1 - near) ** 2 * c.w * 0.5;
    const half = 1 + near * c.w * 0.46;
    c.rect(0, y, c.w, 1, stripe ? "g" : "f");
    c.rect(Math.round(middle - half * 1.14), y, Math.round(half * 2.28), 1, stripe ? "i" : "e");
    c.rect(Math.round(middle - half), y, Math.round(half * 2), 1, "h");
    if (stripe) c.rect(Math.round(middle - half * 0.05), y, Math.max(1, Math.round(half * 0.1)), 1, "e");
  }
};

const deep: Painter = (c, random) => {
  c.sky(c.h, "dcbag");
  for (let i = 0; i < 4; i++) {
    const x = between(random, 0, c.w);
    for (let y = 0; y < c.h * 0.42; y++) if ((x + y) % 2 === 0) c.rect(x + Math.round(y * 0.35), y, 3, 1, "e");
  }
  for (let x = 0; x < c.w; x += between(random, 3, 6)) {
    const height = between(random, c.h * 0.08, c.h * 0.32);
    for (let y = 0; y < height; y++) c.rect(x + Math.round(Math.sin(y * 0.4 + x) * 1.4), c.h - y, 2, 1, x % 2 ? "h" : "f");
  }
  c.ridge(c.h * 0.98, c.h * 0.07, random, "h");
  const school = between(random, 1, 3);
  for (let n = 0; n < school; n++) {
    const s = Math.round(Math.min(c.w, c.h) * (n === 0 ? 0.16 : 0.08));
    const cx = Math.round(c.w * (0.28 + random() * 0.44));
    const cy = Math.round(c.h * (n === 0 ? 0.42 : n === 1 ? 0.2 : 0.6));
    const way = random() < 0.5 ? 1 : -1;
    c.disc(cx, cy, s, (_x, y) => (Math.abs(y) > s * 0.7 ? null : y > s * 0.2 ? "e" : "i"));
    for (let i = 0; i < s; i++) c.rect(cx + way * (s - 1 + i), cy - Math.round(i * 0.7), 1, Math.round(i * 1.4) + 1, "i");
    c.rect(cx - way * Math.round(s * 0.5), cy - Math.ceil(s * 0.2), n ? 1 : 2, n ? 1 : 2, "h");
    for (let i = 0; i < 4; i++) c.rect(cx - way * (s + 3 + i), cy - 4 - i * 5, 1 + (i % 2), 1 + (i % 2), "e");
  }
};

const tiles: Painter = (c, random) => {
  const size = Math.max(8, Math.round(Math.min(c.w, c.h) / 4));
  const inks = "bcdegi";
  for (let ty = 0; ty * size < c.h; ty++) {
    for (let tx = 0; tx * size < c.w; tx++) {
      const x0 = tx * size;
      const y0 = ty * size;
      const back = random() < 0.5 ? "h" : "g";
      const ink = inks[between(random, 0, inks.length - 1)]!;
      const shape = between(random, 0, 4);
      c.rect(x0, y0, size, size, back);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = shape & 1 ? x : size - 1 - x;
          const v = shape & 2 ? y : size - 1 - y;
          const inside = shape === 4 ? (x - size / 2 + 0.5) ** 2 + (y - size / 2 + 0.5) ** 2 < (size * 0.34) ** 2 : u * u + v * v < size * size * 0.94;
          if (inside) c.put(x0 + x, y0 + y, ink);
        }
      }
    }
  }
};

const city: Painter = (c, random) => {
  c.sky(Math.round(c.h * 0.9));
  if (random() < 0.6) c.disc(Math.round(c.w * (0.2 + random() * 0.6)), Math.round(c.h * 0.2), Math.round(Math.min(c.w, c.h) * 0.1), "e");
  for (const [key, light, low, high] of [["f", "c", 0.36, 0.6], ["g", "i", 0.18, 0.42]] as const) {
    for (let x = -between(random, 0, 4); x < c.w;) {
      const width = between(random, 7, 12);
      const top = Math.round(c.h * (1 - low - random() * (high - low))) - Math.round(c.h * 0.16);
      c.rect(x, top, width, c.h, key);
      if (random() < 0.4) c.rect(x + (width >> 1), top - 5, 1, 5, key);
      for (let y = top + 3; y < c.h; y += 4) {
        for (let i = x + 2; i < x + width - 2; i += 3) if (random() < 0.42) c.rect(i, y, 1, 2, light);
      }
      x += width + between(random, 0, 1);
    }
  }
};

const forest: Painter = (c, random) => {
  c.sky(Math.round(c.h * 0.8), "dcb");
  c.disc(Math.round(c.w * (0.3 + random() * 0.4)), Math.round(c.h * 0.3), Math.round(Math.min(c.w, c.h) * 0.2), "e");
  for (const [key, base, size, gap] of [["f", 0.62, 0.3, 7], ["g", 0.8, 0.42, 11], ["h", 1.02, 0.5, 17]] as const) {
    c.rect(0, Math.round(c.h * base) - 2, c.w, c.h, key);
    for (let x = -between(random, 0, 6); x < c.w + 6; x += gap + between(random, 0, 4)) {
      const height = Math.round(Math.min(c.h, c.w * 1.4) * size * (0.7 + random() * 0.5));
      const foot = Math.round(c.h * base);
      for (let y = 0; y < height; y++) {
        // Three skirts, each wider than the one above.
        const skirt = (y % Math.max(3, Math.round(height / 3))) * 0.42 + y * 0.13;
        c.rect(x - Math.round(skirt), foot - height + y, Math.round(skirt) * 2 + 1, 1, key);
      }
    }
  }
};

const temple: Painter = (c, random) => {
  const horizon = Math.round(c.h * 0.7);
  c.sky(horizon);
  const cx = Math.round(c.w * (c.w > c.h ? 0.3 + random() * 0.4 : 0.5));
  c.disc(cx, Math.round(c.h * 0.24), Math.round(Math.min(c.w, c.h) * 0.13), "e");
  c.ridge(horizon, c.h * 0.1, random, "f");
  c.rect(0, horizon, c.w, c.h, "h");
  const steps = between(random, 5, 7);
  const rise = Math.max(3, Math.round((c.h * 0.4) / steps));
  for (let i = 0; i < steps; i++) {
    const half = 5 + i * 3;
    const y = horizon + 4 - (steps - i) * rise;
    c.rect(cx - half, y, half * 2, rise, "g");
    c.rect(cx - half, y, half * 2, 1, "d");
    c.rect(cx + Math.round(half * 0.4), y + 1, Math.round(half * 0.6), rise - 1, "h");
  }
  c.rect(cx - 2, horizon + 4 - steps * rise, 4, 4, "i");
  c.rect(cx - 2, horizon + 4 - (steps - 1) * rise, 3, (steps - 1) * rise, "c");
  for (let y = horizon + 5; y < c.h; y += 3) c.rect(cx - 3 - (y - horizon), y, 6 + (y - horizon) * 2, 1, "f");
};

const PAINTERS: readonly Painter[] = [valley, tower, orbit, road, deep, tiles, city, forest, temple];

export interface Scene extends PixelArt {
  /** Dark enough for light text, and never the colour of the window. */
  readonly band: string;
}

const cache = new Map<string, Scene>();

export function paintScene(name: string, shape: "cover" | "wide"): Scene {
  const id = `${shape}:${name.trim().toLowerCase()}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const random = seeded(name);
  const palette = PALETTES[Math.floor(random() * PALETTES.length)]!;
  const painter = PAINTERS[Math.floor(random() * PAINTERS.length)]!;
  const canvas = shape === "cover" ? new Canvas(48, 72) : new Canvas(176, 56);
  painter(canvas, random);
  const rows = canvas.grid.map((row) => row.join(""));
  const used = new Set(rows.join(""));
  const art: Scene = {
    rows,
    band: palette[6],
    palette: Object.fromEntries([...KEYS].flatMap((key, i) => (used.has(key) ? [[key, palette[i]!]] : []))),
  };
  cache.set(id, art);
  return art;
}
