import { getBadge, type BadgeData, type BadgeId } from "@unlockd/ui";

/** The hero level. One world pixel is `--px` CSS pixels, so a badge is exactly one 16 px tile. */
export const W = 560;
export const H = 150;

/** Places the game logic and the painter agree on. */
export const FIRE_X = 34;
export const WATER = { from: 132, to: 158, top: 111 } as const;
export const CHEST_X = 224;
export const PIT = { from: 300, to: 326, floor: 116 } as const;
export const WALL_X = 486;
export const START_X = 108;

/** Each badge lies buried under the place where it is earned. */
const bury = (id: BadgeId, x: number, y: number) => ({ badge: getBadge(id), x, y });
export const BURIED: readonly { badge: BadgeData; x: number; y: number }[] = [
  bury("mimic", CHEST_X - 8, 121),
  bury("campfire", FIRE_X - 8, 121),
  bury("diving-helmet", 137, 127),
  bury("spikes", 305, 124),
  bury("secret-exit", 494, 121),
];

/** Colours live in three banks: follow the flood, stay grey, stay in colour. */
export const BANK = 85;
export const GREY = BANK;
export const COLOUR = BANK * 2;

const inks: string[] = [];
export function ink(hex: string): number {
  const at = inks.indexOf(hex);
  if (at >= 0) return at;
  if (inks.length === BANK) throw new Error("Palette is full");
  return inks.push(hex) - 1;
}

const PAGE = "#14161b";
const SKY = [PAGE, "#152027", "#173039", "#1f4a50", "#3c6f69", "#a48b5e", "#e0964f", "#ff7f47"] as const;

const C = {
  star: "#ffe9b8", sun: "#fff1cf", haze: "#ffb667",
  far: "#2f5a5c", near: "#1d3f43", nearLit: "#2a5552",
  leaf: "#2e9a5c", leafLit: "#93d65c", leafDark: "#17504a", bark: "#5a3328",
  grass: "#58c24a", grassLit: "#b9ec62", root: "#2e7a3e",
  soil: "#8a4a33", soilLit: "#a9603c", soilDark: "#6a3529", deep: "#4a2724", deeper: "#2c1d20",
  water: "#2f7fd6", waterLit: "#b5f0f5", waterDeep: "#1d4a9a",
  stone: "#6a7088", stoneLit: "#9aa1b8", stoneDark: "#454b63", mortar: "#2b2d42",
  ink: "#17131f", paper: "#f8f4e6", signal: "#ff6b3d", red: "#dc3b3f",
  wood: "#b97748", woodLit: "#ebc28a", woodDark: "#7a4334", gold: "#ffb63d", goldLit: "#ffe58a", coat: "#2f62c9", pink: "#f291a5",
} as const;

export type Pixels = Uint8Array;
type Fill = (x: number, y: number, w: number, h: number, hex: string) => void;

export function brush(buffer: Pixels, width: number, height: number) {
  const put = (x: number, y: number, hex: string, bank = 0) => {
    if (x >= 0 && y >= 0 && x < width && y < height) buffer[y * width + x] = ink(hex) + bank;
  };
  const rect: Fill = (x, y, w, h, hex) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, hex);
  };
  return { put, rect };
}

/** Height of the walkable surface at each column. */
export function groundAt(x: number): number {
  if (x < 0 || x >= W) return 0;
  if (x >= WATER.from && x < WATER.to) return 124;
  if (x >= PIT.from && x < PIT.to) return PIT.floor;
  if (x >= 440) return 90;
  if (x >= 392) return 97;
  return 104;
}

// Every colour is known up front, so the lookup tables never miss one.
for (const hex of [...SKY, ...Object.values(C), ...BURIED.flatMap(({ badge }) => Object.values(badge.palette))]) ink(hex);

const noise = (x: number, y: number): number => ((x * 73 + y * 151 + ((x * y) % 17) * 31) % 97) / 97;

export function paintWorld(): Pixels {
  const world = new Uint8Array(W * H);
  const { put, rect } = brush(world, W, H);

  // Sky: flat bands that trade pixels where they meet. The top one is the page background.
  const edges = [0, 22, 38, 52, 64, 74, 82, 89];
  SKY.forEach((hex, band) => {
    const top = edges[band] ?? 0;
    rect(0, top, W, H - top, hex);
    if (band === 0) return;
    for (let x = 0; x < W; x++) {
      if (x % 2 === band % 2) put(x, top - 1, hex);
      if (x % 4 === (band % 2) * 2) put(x, top - 2, hex);
    }
  });
  for (let i = 0; i < 90; i++) {
    const x = (i * 97 + 31) % W;
    const y = (i * 41 + 7) % 50;
    put(x, y, i % 3 ? SKY[4] : C.star);
  }

  const sun = { x: 262, y: 70, r: 16 };
  for (let y = -sun.r; y <= sun.r; y++) {
    for (let x = -sun.r; x <= sun.r; x++) {
      if (x * x + y * y <= sun.r * sun.r + sun.r * 0.6) put(sun.x + x, sun.y + y, C.sun);
    }
  }
  for (const [x, y, w] of [[60, 62, 44], [226, 74, 30], [246, 80, 52], [352, 58, 38], [410, 72, 50], [148, 79, 40]] as const) {
    rect(x + 8, y - 1, Math.round(w * 0.4), 1, C.haze);
    rect(x, y, w, 1, C.haze);
    rect(x + 6, y + 1, w - 16, 1, C.haze);
  }

  const ridge = (base: number, a: number, b: number, tall: number, hex: string, lit?: string) => {
    for (let x = 0; x < W; x++) {
      const top = Math.round(base - Math.abs(Math.sin(x * a + 0.4) * tall) - Math.abs(Math.sin(x * b + 1.7) * tall * 0.45));
      rect(x, top, 1, H - top, hex);
      if (lit && x % 2) put(x, top, lit);
    }
  };
  ridge(98, 0.021, 0.083, 24, C.far);
  ridge(105, 0.034, 0.13, 15, C.near, C.nearLit);

  // Ground, cut open so you can see what is buried in it.
  for (let x = 0; x < W; x++) {
    const top = groundAt(x);
    const flooded = x >= WATER.from && x < WATER.to;
    if (flooded) rect(x, WATER.top, 1, top - WATER.top, C.water);
    for (let y = top; y < H; y++) {
      const depth = y - top;
      const n = noise(x, y);
      const line = Math.round(Math.sin(x * 0.05) * 2 + Math.sin(x * 0.013) * 3);
      const level = y + line;
      let hex: string = level < 114 ? C.soil : level < 126 ? C.soilDark : level < 138 ? C.deep : C.deeper;
      if (level < 114 && n > 0.93) hex = C.soilLit;
      if (level >= 114 && level < 126 && n > 0.95) hex = C.soil;
      if (level >= 126 && level < 138 && n > 0.96) hex = C.soilDark;
      if ((level === 113 || level === 125 || level === 137) && (x + y) % 2) hex = level < 114 ? C.soilDark : level < 126 ? C.deep : C.deeper;
      // Fade into the page.
      if (y >= 143 && (x + y) % 2 === 0) hex = PAGE;
      if (y >= 146 && (x % 4 !== 1 || y % 2)) hex = PAGE;
      if (y >= 149) hex = PAGE;
      if (!flooded && !(x >= PIT.from && x < PIT.to)) {
        if (depth === 0) hex = x % 3 ? C.grassLit : C.grass;
        else if (depth < 3) hex = C.grass;
        else if (depth === 3) hex = x % 5 < 3 ? C.grass : C.root;
        else if (depth === 4 && x % 5 === 1) hex = C.root;
      }
      put(x, y, hex);
    }
  }
  // Loose stones.
  for (let i = 0; i < 34; i++) {
    const x = (i * 83 + 9) % W;
    const y = 112 + ((i * 29) % 26);
    if (y < groundAt(x) + 7) continue;
    rect(x, y, 4, 2, C.stone);
    rect(x + 1, y - 1, 2, 1, C.stoneLit);
  }
  for (let i = WATER.from; i < WATER.to; i++) put(i, WATER.top, i % 6 < 4 ? C.waterLit : C.water);
  rect(WATER.from, 118, WATER.to - WATER.from, 6, C.waterDeep);
  for (let i = WATER.from; i < WATER.to; i += 2) put(i, 117, C.waterDeep);

  // Trees stand behind everything the player touches.
  const pine = (x: number, tall: number, scale = 1) => {
    const base = groundAt(x);
    rect(x - 1, base - 5, 3, 5, C.bark);
    for (let j = 0; j < tall; j++) {
      const tier = j % 7;
      const half = Math.round((1 + (j / tall) * 5 + tier * 0.55) * scale);
      const y = base - 5 - tall + j;
      rect(x - half, y, half * 2 + 1, 1, tier === 6 ? C.leafDark : C.leaf);
      rect(x - half, y, Math.max(1, half - 1), 1, tier === 6 ? C.leaf : j % 7 < 2 ? C.leafLit : C.leaf);
    }
  };
  for (const [x, tall] of [[10, 27], [62, 34], [76, 22], [184, 30], [196, 20], [274, 26], [346, 33], [360, 21], [372, 28], [412, 24], [428, 34]] as const) pine(x, tall);

  // Grass, flowers and a sign that points the right way, which is the wrong one.
  for (let i = 0; i < 80; i++) {
    const x = (i * 47 + 5) % (WALL_X - 4);
    const base = groundAt(x);
    if (base > 104) continue;
    put(x, base - 1, C.grassLit);
    if (i % 3 === 0) put(x, base - 2, C.grass);
    if (i % 9 === 0) { put(x, base - 2, C.grass); put(x, base - 3, i % 2 ? C.goldLit : C.red); }
  }
  rect(94, 94, 2, 10, C.woodDark);
  rect(88, 89, 15, 7, C.wood);
  rect(88, 89, 15, 1, C.woodLit);
  rect(103, 91, 2, 3, C.wood);
  rect(91, 92, 8, 1, C.woodDark);
  rect(97, 91, 1, 3, C.woodDark);

  // A log seat by the fire.
  rect(FIRE_X + 11, 101, 12, 3, C.woodDark);
  rect(FIRE_X + 11, 101, 12, 1, C.wood);
  rect(FIRE_X - 7, 102, 14, 2, C.stone);
  for (let i = 0; i < 14; i += 4) rect(FIRE_X - 7 + i, 102, 2, 1, C.stoneLit);

  // Spikes.
  for (let x = PIT.from; x < PIT.to; x += 4) {
    rect(x, PIT.floor - 2, 4, 2, C.stone);
    rect(x + 1, PIT.floor - 5, 2, 3, C.stoneLit);
    put(x + 1, PIT.floor - 7, C.paper);
    put(x + 1, PIT.floor - 6, C.paper);
  }

  // The keep. One of these bricks is lying.
  const base = groundAt(WALL_X);
  const keep = (x: number, y: number, w: number) => {
    rect(x, y, w, base - y, C.stone);
    for (let j = y; j < base; j += 5) {
      rect(x, j + 4, w, 1, C.stoneDark);
      const shift = ((j - y) / 5) % 2 ? 5 : 0;
      for (let i = x + shift; i < x + w; i += 10) rect(i, j, 1, 5, C.stoneDark);
      for (let i = x + shift + 1; i < x + w; i += 10) if (noise(i, j) > 0.55) rect(i, j, 6, 1, C.stoneLit);
    }
    rect(x, y, 1, base - y, C.stoneLit);
    for (let i = x; i < x + w; i += 9) {
      rect(i, y - 5, 5, 5, C.stone);
      rect(i, y - 5, 5, 1, C.stoneLit);
    }
  };
  keep(WALL_X + 20, 22, 32);
  keep(WALL_X, 46, 80);
  for (const [x, y] of [[WALL_X + 31, 30], [WALL_X + 26, 56], [WALL_X + 52, 56]] as const) {
    rect(x, y, 6, 9, C.ink);
    rect(x + 1, y + 1, 4, 8, C.gold);
    rect(x + 1, y + 1, 4, 3, C.goldLit);
  }
  rect(WALL_X + 45, 8, 1, 14, C.ink);
  rect(WALL_X + 46, 8, 11, 6, C.signal);
  rect(WALL_X + 55, 10, 2, 2, PAGE);

  return world;
}

type Sprite = readonly string[];
const KEY: Record<string, string> = {
  x: C.paper, k: C.ink, r: C.signal, b: C.coat, w: C.wood, W: C.woodLit, d: C.woodDark,
  y: C.gold, Y: C.goldLit, o: C.signal, R: C.red, m: C.pink, s: C.stoneLit,
};

/** Someone small with a long scarf. Faces right. */
export const HERO: Record<"idle" | "runA" | "runB" | "air" | "sit" | "down", Sprite> = {
  idle: ["  xxxxxxx", "  xxxxxxx", "  xxxkxkx", "  xxxkxkx", "  xxxxxxx", " rrrrrrrr", "rr rrrrr ", "r  bbbbb ", "r  bbbbb ", "   bbbbb ", "   bb bb ", "   kk kk "],
  runA: ["  xxxxxxx", "  xxxxxxx", "  xxxkxkx", "  xxxkxkx", "  xxxxxxx", "rrrrrrrrr", "r  rrrrr ", "   bbbbb ", "   bbbbbb", "  bbb bb ", " kk    kk", "         "],
  runB: ["  xxxxxxx", "  xxxxxxx", "  xxxkxkx", "  xxxkxkx", "  xxxxxxx", " rrrrrrrr", "rr rrrrr ", "r  bbbbb ", "   bbbbb ", "   bbbbb ", "    bbb  ", "    kkk  "],
  air: ["r xxxxxxx", "r xxxxxxx", "rrxxxkxkx", " rxxxkxkx", " rxxxxxxx", "  rrrrrrr", "   rrrrr ", "  bbbbbbb", "   bbbbb ", "  bbb bbb", "  kk   kk", "         "],
  sit: ["         ", "         ", "  xxxxxxx", "  xxxxxxx", "  xxxkxkx", "  xxxkxkx", "  xxxxxxx", " rrrrrrrr", "rr rrrrr ", "r  bbbbbb", "   bbbbbb", "   bbb kk"],
  down: ["         ", "         ", "         ", "         ", "         ", "         ", "  xxxxx  ", "  xxxxx  ", "rrxkxkx  ", "rrxxxxxbb", "rrrrrrbbk", " rrrrbbbk"],
};

const CHEST: Record<"shut" | "open", Sprite> = {
  shut: ["              ", "              ", "  dddddddddd  ", " dWWWWWWWWWWd ", " dwwwwwwwwwwd ", " dyyyyyyyyyyd ", " dddddyydddd  ", " dwwwwyywwwwd ", " dwwwwkkwwwwd ", " dwwwwyywwwwd ", " dddddddddddd "],
  open: ["  dddddddddd  ", " dWWWWWWWWWWd ", " dwRRwwwwRRwd ", " dyyyyyyyyyyd ", " kxkkxkkxkkxk ", " kkkkkkkkkkkk ", " kkkmmmmkkkkk ", " kxkmmmmxkkxk ", " dwwmmmmwwwwd ", " dwwwmmwwwwwd ", " dddddddddddd "],
};

const FIRE: readonly Sprite[] = [
  ["    o    ", "   oo  o ", " o oyo o ", " ooyyoo  ", " oyYYyoo ", "ooyYYyyo ", "oyYxxYyo ", " oyYxYyo ", "dwddwwddw"],
  ["     o   ", " o  oo   ", " o ooyo  ", "  ooyyoo ", " ooyYyyo ", " oyYYYyoo", " oyYxxYyo", " oyYxYyo ", "dwddwwddw"],
];

export interface View { buffer: Pixels; width: number; height: number; camera: number }

function stamp(view: View, sprite: Sprite, x: number, y: number, flip = false): void {
  const { put } = brush(view.buffer, view.width, view.height);
  const left = x - view.camera;
  const top = y - (H - view.height);
  sprite.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const hex = KEY[row[flip ? row.length - 1 - i : i] ?? " "];
      if (hex) put(left + i, top + j, hex);
    }
  });
}

export interface Scene {
  x: number;
  y: number;
  flip: boolean;
  pose: keyof typeof HERO;
  chest: boolean;
  /** Bricks knocked out of the wall, 0 to 3. */
  wall: number;
  tick: number;
  /** Rows of each buried badge already in colour, 0 to 16. */
  filled: readonly number[];
}

let backdrop: Pixels | null = null;

/** Draws one frame. `view.height` may be less than H: the sky is cropped, never the ground. */
export function paintFrame(view: View, scene: Scene): void {
  backdrop ??= paintWorld();
  const { buffer, width, height, camera } = view;
  const crop = H - height;
  for (let y = 0; y < height; y++) {
    const from = (y + crop) * W + camera;
    buffer.set(backdrop.subarray(from, from + width), y * width);
  }
  const { put, rect } = brush(buffer, width, height);

  if (scene.wall > 0) {
    const x = WALL_X - camera;
    const foot = groundAt(WALL_X) - crop;
    const cracks: readonly (readonly [number, number])[] = [[2, 6], [3, 7], [4, 8], [4, 9], [3, 10], [7, 12], [8, 13], [6, 4], [7, 3], [9, 9], [10, 8]];
    if (scene.wall < 3) {
      for (const [i, j] of cracks.slice(0, scene.wall * 6)) rect(x + i, foot - j - 1, 1, 2, C.ink);
    } else {
      rect(x, foot - 18, 20, 18, C.ink);
      rect(x, foot - 16, 18, 16, C.gold);
      rect(x, foot - 13, 15, 13, C.goldLit);
      rect(x, foot - 9, 11, 9, C.sun);
    }
  }
  BURIED.forEach(({ badge, x, y }, i) => {
    const filled = scene.filled[i] ?? 0;
    rect(x - 1 - camera, y - 1 - crop, 18, 18, C.ink);
    badge.rows.forEach((row, j) => {
      const bank = 16 - j <= filled ? COLOUR : GREY;
      for (let k = 0; k < 16; k++) put(x + k - camera, y + j - crop, badge.palette[row[k] ?? ""] ?? C.ink, bank);
    });
  });
  stamp(view, CHEST[scene.chest ? "open" : "shut"], CHEST_X - 7, 93);
  stamp(view, FIRE[Math.floor(scene.tick / 9) % 2] as Sprite, FIRE_X - 4, 94);
  stamp(view, HERO[scene.pose], Math.round(scene.x) - 5, Math.round(scene.y) - 12, scene.flip);
  // Water in front of whoever fell into it.
  if (scene.y > WATER.top + 3 && scene.x > WATER.from - 4 && scene.x < WATER.to + 4) {
    for (let y = WATER.top; y < 124; y++) {
      for (let x = WATER.from; x < WATER.to; x++) if ((x + y) % 2) put(x - camera, y - crop, y < 118 ? C.water : C.waterDeep);
    }
  }
}

const rgb = (hex: string): readonly [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

/** Luminance only, on the page's own cool tint, so the locked world sits in the page. */
function locked(hex: string): readonly [number, number, number] {
  if (hex === PAGE) return rgb(hex);
  const [r, g, b] = rgb(hex);
  const v = Math.round(18 + 138 * Math.pow((0.299 * r + 0.587 * g + 0.114 * b) / 255, 1.05));
  return [v, v + 1, v + 6];
}

/** Lookup tables from buffer value to little-endian RGBA: [locked, unlocked]. */
export function tables(): readonly [Uint32Array, Uint32Array] {
  const pack = ([r, g, b]: readonly [number, number, number]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  const grey = new Uint32Array(256);
  const colour = new Uint32Array(256);
  inks.forEach((hex, i) => {
    const off = pack(locked(hex));
    const on = pack(rgb(hex));
    grey[i] = off;
    colour[i] = on;
    grey[i + GREY] = colour[i + GREY] = off;
    grey[i + COLOUR] = colour[i + COLOUR] = on;
  });
  return [grey, colour];
}

/** Resting state: before anything is earned, or just after the first unlock. */
export function still(unlocked: boolean): Scene {
  return {
    x: unlocked ? CHEST_X - 14 : START_X,
    y: 104,
    flip: false,
    pose: "idle",
    chest: unlocked,
    wall: 0,
    tick: 0,
    filled: BURIED.map((_, i) => (unlocked && i === 0 ? 16 : 0)),
  };
}
