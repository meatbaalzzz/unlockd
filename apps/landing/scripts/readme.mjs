// Draws the pictures of the repository's README into .github/readme/, from the same level,
// badges and mark as the site. Run it by hand after changing any of them:
//   node apps/landing/scripts/readme.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";
import { encodeGif } from "./gif.mjs";

const sharp = createRequire(import.meta.url)("sharp");
const root = fileURLToPath(new URL("..", import.meta.url));
const out = fileURLToPath(new URL("../../../.github/readme/", import.meta.url));
// The level only needs the drawings of the package, and Node cannot read the CSS of the rest.
const ui = fileURLToPath(new URL("../../../packages/ui/src/", import.meta.url));
const config = { root, configFile: false, logLevel: "error", resolve: { alias: { "@unlockd/ui": `${ui}badges/data.ts` } } };
const load = async (file) => (await runnerImport(file, config)).module;

const { BURIED, COLOUR, H, HERO, PIT, W, WATER, brush, ink, paintFrame, paintWorld, still, tables } = await load(`${root}src/level/world.ts`);
const { Game } = await load(`${root}src/level/game.ts`);
const { MARK } = await load(`${ui}brand/mark.ts`);
const { getBadge } = await load(`${ui}badges/data.ts`);
const { toSvg } = await load(`${ui}badges/pixels.ts`);

const SCALE = 6;
const VIEW = { x: 84, y: 7, w: 280, h: 138 };
const FPS = 25;
const TICKS = 60 / FPS; // the level runs at sixty steps a second

const C = {
  ink: "#17131f", paper: "#f8f4e6", shade: "#c3c9d9", page: "#14161b",
  signal: "#ff6b3d", coat: "#2f62c9",
  gold: "#ffb63d", goldLit: "#ffe58a", bronze: "#b97748",
  wood: "#7a4334", woodLit: "#b97748", woodDark: "#5a3328", woodDeep: "#3b2027",
  slot: "#333846", slotEdge: "#14161b", slotDark: "#1c1f27",
};
const HERO_KEY = { x: C.paper, k: C.ink, r: C.signal, b: C.coat };

// The name, in blocks of two level pixels, with the weight and width of the wordmark.
const BLOCK = 2;
const times = (n, row) => Array(n).fill(row);
const GLYPHS = {
  U: [...times(10, "###....###"), "##########", "##########", ".########."],
  n: [...times(4, "........."), "###.####.", "#########", "####.####", ...times(6, "###...###")],
  l: times(13, "###"),
  o: [...times(4, "........."), ".#######.", "#########", ...times(5, "###...###"), "#########", ".#######."],
  c: [...times(4, "........."), ".#######.", "#########", "###...###", ...times(3, "###......"), "###...###", "#########", ".#######."],
  k: [...times(4, "###......"), "###..####", "###.####.", "#######..", "######...", "######...", "#######..", "###.####.", "###..####", "###..####"],
  d: [...times(4, "......###"), ".####.###", "#########", "####.####", ...times(3, "###...###"), "####.####", "#########", ".####.###"],
};

/** Everything that comes out of the chest, with its place in the sky. */
const PIECES = (() => {
  const gap = 2 * BLOCK;
  const names = [..."Unlockd"];
  const width = (glyph) => glyph[0].length * BLOCK;
  const mark = MARK.rows.length * BLOCK;
  const total = mark + 10 + names.reduce((sum, name) => sum + width(GLYPHS[name]) + gap, -gap);
  let x = VIEW.x + Math.round((VIEW.w - total) / 2);
  const top = 19;
  const pieces = [{ rows: MARK.rows, key: MARK.palette, x, y: top, w: mark, h: mark }];
  x += mark + 10;
  for (const name of names) {
    const rows = GLYPHS[name];
    pieces.push({ rows, x, y: top + 3, w: width(rows), h: rows.length * BLOCK });
    x += width(rows) + gap;
  }
  return pieces;
})();

const CHEST = { x: 224, floor: 104, w: 38, body: 16 };
const MOUTH = CHEST.floor - CHEST.body;

// When things happen, in seconds.
const T = {
  arrive: 1.5, shake: [1.75, 2.45], open: 2.45, flood: [2.6, 3.7], first: 2.75, every: 0.2, flight: 0.72,
  glints: [5.2, 7.6], leave: 7.2, back: 9.4, shut: 10.15, drain: [10.0, 10.5], end: 10.9,
};

const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const mix = (a, b, t) => a + (b - a) * t;
const during = ([from, to], t) => clamp((t - from) / (to - from));

const backdrop = paintWorld();
for (const hex of [...Object.values(C), ...Object.values(MARK.palette), "#fff1cf", "#b5f0f5"]) ink(hex);
const [greys, colours] = tables();

function paint(t, game) {
  const buffer = backdrop.slice();
  const { put } = brush(buffer, W, H);
  const rect = (x, y, w, h, hex, bank = 0) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, hex, bank);
  };
  // Rows from here down are in colour.
  const flood = Math.round(mix(H, VIEW.y - 1, during(T.flood, t)) + (t > T.drain[0] ? during(T.drain, t) * (H - VIEW.y + 1) : 0));

  for (const { badge, x, y } of BURIED) {
    rect(x - 1, y - 1, 18, 18, C.ink);
    badge.rows.forEach((row, j) => [...row].forEach((key, i) => put(x + i, y + j, badge.palette[key])));
  }
  for (let x = WATER.from; x < WATER.to; x++) {
    if ((x + Math.floor(t * 5)) % 7 === 0) put(x, WATER.top + 2, "#b5f0f5");
  }

  slots(put);
  const lid = lidAt(t);
  chestBack(rect, put, lid, t);
  if (lid === 3) rays(put, t);
  PIECES.forEach((piece, i) => flying(put, piece, i, t, false));
  chestFront(rect, put, lid, t);
  PIECES.forEach((piece, i) => flying(put, piece, i, t, true));
  hero(put, game);

  const table = new Uint32Array(VIEW.w * VIEW.h);
  for (let y = 0; y < VIEW.h; y++) {
    const row = y + VIEW.y;
    const bank = row >= flood ? colours : greys;
    for (let x = 0; x < VIEW.w; x++) table[y * VIEW.w + x] = bank[buffer[row * W + VIEW.x + x]];
    if (row === flood && t > T.flood[0] && t < T.end) table.fill(colours[ink(C.paper) + COLOUR], y * VIEW.w, (y + 1) * VIEW.w);
  }
  return table;
}

/** Where each piece will go: there from the start, still locked. */
function slots(put) {
  for (const piece of PIECES) {
    each(piece, (i, j) => put(piece.x + i, piece.y + j + 2, C.slotEdge, COLOUR));
    each(piece, (i, j, key) => put(piece.x + i, piece.y + j, piece.key && key !== "#" ? C.slotDark : C.slot, COLOUR));
  }
}

function each(piece, draw) {
  piece.rows.forEach((row, j) => [...row].forEach((key, i) => {
    if (key === ".") return;
    // The mark is a square with its corners taken off.
    const edge = piece.rows.length - 1;
    if (piece.key && (i === 0 || i === edge) && (j === 0 || j === edge)) return;
    for (let b = 0; b < BLOCK * BLOCK; b++) draw(i * BLOCK + (b % BLOCK), j * BLOCK + Math.floor(b / BLOCK), key, i, j);
  }));
}

function flying(put, piece, i, t, front) {
  const born = T.first + i * T.every;
  const gone = T.back + (PIECES.length - 1 - i) * 0.05;
  if (t < born || t > gone + 0.4) return;
  const going = t > gone;
  const p = going ? 1 - clamp((t - gone) / 0.4) : clamp((t - born) / T.flight);
  const from = { x: CHEST.x - piece.w / 2, y: MOUTH + 2 };
  // Up first, sideways later, and a little past its place before it settles.
  const lift = going ? p : 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2);
  const slide = going ? p : p * p * (3 - 2 * p);
  const x = Math.round(mix(from.x, piece.x, slide));
  const y = Math.round(mix(from.y, piece.y, lift));
  const inside = p < 0.45;
  if (inside === front) return;
  const flash = !going && t - born > T.flight - 0.02 && t - born < T.flight + 0.1;
  const place = (px, py, hex) => {
    if (inside && py >= MOUTH) return;
    put(px, py, hex, COLOUR);
  };
  each(piece, (a, b) => {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [0, 2], [0, 3], [-1, 2], [1, 2]]) place(x + a + dx, y + b + dy, C.ink);
  });
  if (!piece.key) each(piece, (a, b) => place(x + a, y + b + 2, C.signal));
  each(piece, (a, b, key) => place(x + a, y + b, flash ? C.paper : piece.key ? piece.key[key] : C.paper));
  if (p < 1 || going) return;

  for (const start of T.glints) {
    const sweep = PIECES[0].x + (t - start) * 340;
    each(piece, (a, b) => {
      const d = piece.x + a + (b + piece.y - PIECES[0].y) * 0.6 - sweep;
      if (d > 0 && d < 9) place(x + a, y + b, piece.key ? "#fff1cf" : C.goldLit);
    });
  }
  const age = t - born - T.flight;
  if (age < 0.32) {
    const r = 2 + Math.floor(age / 0.08) * 2;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const [cx, cy] = [dx < 0 ? x - r : x + piece.w - 1 + r, dy < 0 ? y - r : y + piece.h + r];
      put(cx, cy, C.goldLit, COLOUR);
      if (age < 0.16) put(cx + dx, cy + dy, C.gold, COLOUR);
    }
  }
}

/** 0 shut, 1 ajar, 2 half way, 3 open. */
function lidAt(t) {
  if (t < T.open) return 0;
  if (t > T.shut) return Math.max(0, 2 - Math.floor((t - T.shut) / 0.08));
  return Math.min(3, 1 + Math.floor((t - T.open) / 0.08));
}

const LID = [
  { lift: 0, h: 10, inside: 0 }, { lift: 2, h: 10, inside: 0 },
  { lift: 5, h: 7, inside: 2 }, { lift: 5, h: 4, inside: 10 },
];

function shakeAt(t) {
  const [from, to] = T.shake;
  if (t < from || t > to) return 0;
  return [0, 1, 0, -1][Math.floor((t - from) * FPS) % 4];
}

function chestBack(rect, put, lid, t) {
  const left = CHEST.x - CHEST.w / 2 + shakeAt(t);
  const { lift, h, inside } = LID[lid];
  const top = MOUTH - lift - h - inside;
  const w = CHEST.w;
  // The dark of the chest, with light in it.
  if (lid) {
    rect(left + 1, MOUTH - lift - inside, w - 2, lift + inside + 3, C.ink, COLOUR);
    rect(left + 2, MOUTH - 2, w - 4, 3, C.gold, COLOUR);
    rect(left + 4, MOUTH - (lid === 1 ? 1 : 3), w - 8, 2, C.goldLit, COLOUR);
  }
  // Inside of the lid, once it is up.
  if (inside > 2) {
    const y = MOUTH - lift - inside;
    rect(left + 1, y, w - 2, inside, C.woodDeep);
    rect(left + 3, y, w - 6, inside - 2, C.wood);
    for (let x = left + 9; x < left + w - 6; x += 7) rect(x, y, 1, inside - 2, C.woodDeep);
    rect(left + 3, y + inside - 3, w - 6, 1, C.woodLit);
    rect(left + 1, y, 1, inside, C.gold);
    rect(left + w - 2, y, 1, inside, C.gold);
  }
  // The lid from outside: a barrel seen from the front.
  const curve = [3, 2, 1, 1];
  for (let j = 0; j < h; j++) {
    const inset = curve[j] ?? 0;
    const hex = j < 1 ? C.woodLit : j < Math.ceil(h * 0.5) ? C.woodLit : C.wood;
    rect(left + inset, top + j, w - inset * 2, 1, hex);
    put(left + inset, top + j, C.ink);
    put(left + w - 1 - inset, top + j, C.ink);
    for (const x of [6, w - 10]) {
      rect(left + x, top + j, 4, 1, C.gold);
      put(left + x, top + j, j < h / 2 ? C.goldLit : C.gold);
      put(left + x + 3, top + j, C.bronze);
    }
  }
  rect(left + 4, top - 1, w - 8, 1, C.ink);
  if (h > 5) {
    rect(left + 10, top + Math.floor(h / 2), w - 20, 1, C.wood);
    rect(left + 1, top + h - 2, w - 2, 1, C.gold);
    rect(left, top + h - 1, w, 1, C.ink);
  }
}

function chestFront(rect, put, lid, t) {
  const left = CHEST.x - CHEST.w / 2 + shakeAt(t);
  const { w, body } = CHEST;
  rect(left, MOUTH, w, body, C.ink);
  rect(left + 1, MOUTH, w - 2, body - 1, C.wood);
  rect(left + 1, MOUTH, w - 2, 2, C.gold);
  rect(left + 1, MOUTH, w - 2, 1, C.goldLit);
  for (const y of [6, 11]) rect(left + 1, MOUTH + y, w - 2, 1, C.woodDark);
  for (const y of [3, 7, 12]) rect(left + 1, MOUTH + y, w - 2, 1, C.woodLit);
  rect(left + 1, MOUTH + 2, w - 2, 1, C.woodDeep);
  for (const x of [6, w - 10]) {
    rect(left + x, MOUTH, 4, body - 1, C.gold);
    rect(left + x, MOUTH, 1, body - 1, C.goldLit);
    rect(left + x + 3, MOUTH, 1, body - 1, C.bronze);
    put(left + x + 1, MOUTH + 4, C.ink);
    put(left + x + 1, MOUTH + 12, C.ink);
  }
  rect(left + 1, MOUTH + body - 3, w - 2, 2, C.bronze);
  rect(left + 1, MOUTH + body - 3, w - 2, 1, C.gold);
  // The lock is the mark's square, with a keyhole.
  const x = left + w / 2 - 5;
  const y = MOUTH - (lid ? 0 : 3);
  rect(x - 1, y, 12, 11, C.ink);
  rect(x, y, 10, 10, C.signal);
  rect(x, y, 10, 1, C.goldLit);
  rect(x + 4, y + 3, 2, 5, C.ink);
  rect(x + 3, y + 3, 4, 2, C.ink);
}

/** Light in hard-edged steps, as the level draws everything else. */
function rays(put, t) {
  const age = t - T.open - 0.16;
  const fade = clamp((t - 4.5) / 0.8);
  if (fade >= 1) return;
  const reach = Math.min(64, age * 220);
  const turn = Math.floor(age * 6) * 0.05;
  for (let y = 0; y < reach; y++) {
    const spread = 12 + y * 1.5;
    for (let x = -spread; x <= spread; x++) {
      const angle = Math.atan2(x, y + 14);
      const beam = Math.sin((angle + turn) * 11) > 0.35;
      const px = Math.round(CHEST.x + x);
      const py = MOUTH - 4 - y;
      if (!beam) continue;
      const far = y / 64 + fade;
      const keep = far < 0.3 ? (px + py) % 2 === 0 : far < 0.65 ? px % 2 === 0 && py % 2 === 0 : (px % 4 === 0 && py % 4 === 0) || (px % 4 === 2 && py % 4 === 2);
      if (keep && far < 1.1) put(px, py, far < 0.3 ? C.goldLit : C.gold, COLOUR);
    }
  }
}

function hero(put, game) {
  const [left, top] = [Math.round(game.x) - 5, Math.round(game.y) - 12];
  HERO[game.pose].forEach((row, j) => [...row].forEach((_, i) => {
    const key = row[game.flip ? row.length - 1 - i : i];
    if (HERO_KEY[key]) put(left + i, top + j, HERO_KEY[key]);
  }));
}

/** What the hero does: walk in over the water, wait, jump for joy, leave over the spikes. */
function input(t, x) {
  const over = (hole) => x > hole.from - 9 && x < hole.from + 12;
  const walking = x < 196 || t > T.leave;
  const joy = [3.0, 3.75, 4.5].some((from) => t > from && t < from + 0.2);
  return { left: false, right: walking, jump: walking ? over(WATER) || over(PIT) : joy };
}

function header() {
  const game = new Game();
  game.x = VIEW.x - 6;
  const frames = [];
  let steps = 0;
  for (let f = 0; f < T.end * FPS; f++) {
    const t = f / FPS;
    for (; steps < f * TICKS; steps++) game.step(input(t, game.x));
    frames.push({ colours: paint(t, game), delay: 100 / FPS, t });
  }
  return indexed(VIEW.w, VIEW.h, frames);
}

/** The hero rests by the fire, with the chest open behind. */
function footer() {
  const [top, height] = [58, 58];
  const buffer = new Uint8Array(W * H);
  const frames = [0, 9].map((tick) => {
    paintFrame({ buffer, width: W, height: H, camera: 0 }, { ...still(true), x: 56, y: 101, flip: true, pose: "sit", tick });
    const [, table] = tables();
    const colours = new Uint32Array(VIEW.w * height);
    for (let i = 0; i < colours.length; i++) colours[i] = table[buffer[(top + Math.floor(i / VIEW.w)) * W + (i % VIEW.w)]];
    return { colours, delay: 18 };
  });
  return indexed(VIEW.w, height, frames);
}

/** Numbers the colours and takes the corners off, in steps. Index 0 is transparent. */
function indexed(width, height, frames) {
  const palette = [[0, 0, 0]];
  const index = new Map();
  const cut = [4, 2, 1, 1];
  for (const frame of frames) {
    frame.pixels = Uint8Array.from(frame.colours, (value, i) => {
      const [x, y] = [i % width, Math.floor(i / width)];
      if (Math.min(x, width - 1 - x) < (cut[Math.min(y, height - 1 - y)] ?? 0)) return 0;
      if (!index.has(value)) index.set(value, palette.push([value & 255, (value >> 8) & 255, (value >> 16) & 255]) - 1);
      return index.get(value);
    });
  }
  return { width, height, scale: SCALE, palette, frames };
}

async function png(file, { width, height, scale, palette }, pixels) {
  const raw = Buffer.from([...pixels].flatMap((i) => [...palette[i], i ? 255 : 0]));
  await sharp(raw, { raw: { width, height, channels: 4 } })
    .resize(width * scale, height * scale, { kernel: "nearest" })
    .png({ palette: true, effort: 10, compressionLevel: 9 })
    .toFile(file);
}

/** The badges next to the text. Grey is what is still locked in "What works today". */
const EARNED = ["cartridge", "lantern", "nothing-left", "link-cable", "save-battery", "hand-drawn-map", "memory-card", "small-key", "four-am"];
const LOCKED = ["channel-three", "secret-exit", "boss-door"];

mkdirSync(out, { recursive: true });
const top = header();
writeFileSync(`${out}header.gif`, encodeGif(top));
await png(`${out}header.png`, top, top.frames.find(({ t }) => t >= 5.0).pixels);
const end = footer();
writeFileSync(`${out}footer.gif`, encodeGif(end));
await png(`${out}footer.png`, end, end.frames[0].pixels);
for (const id of EARNED) writeFileSync(`${out}${id}.svg`, `${toSvg(getBadge(id))}\n`);
for (const id of LOCKED) writeFileSync(`${out}${id}-locked.svg`, `${toSvg(getBadge(id), 4, true)}\n`);

// PREVIEW=0.5,3 PREVIEW_DIR=/tmp/x writes single moments of the header, to look at them.
for (const t of (process.env.PREVIEW ?? "").split(",").filter(Boolean).map(Number)) {
  await png(`${process.env.PREVIEW_DIR}/${t.toFixed(2)}.png`, { ...top, scale: 3 }, top.frames.find((f) => f.t >= t).pixels);
}
