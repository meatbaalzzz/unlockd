import type { PixelArt } from "../badges/pixels";

// These become files (npm run drawings) that rarity.css uses as border images and film strips: one
// element per frame, however many badges are on screen.

type Ramp = Readonly<Record<"W" | "Y" | "o" | "r", string>>;

const INK = "#17131f";
/** Highlight, light, base, shadow. */
const RAMPS = {
  uncommon: { W: "#d6fff0", Y: "#8fe0cd", o: "#45a999", r: "#1f6f69" },
  rare: { W: "#e4f6ff", Y: "#9ed2ff", o: "#4a93e6", r: "#2a57ac" },
  epic: { W: "#ffe9ef", Y: "#ffb0cb", o: "#e65a94", r: "#98306a" },
  legendary: { W: "#fff6d8", Y: "#ffc04a", o: "#ff6b3d", r: "#a82f2a" },
  gold: { W: "#fffbe0", Y: "#ffe07a", o: "#e3a22c", r: "#95600f" },
} as const satisfies Record<string, Ramp>;

function paint(rows: readonly string[], ramp: Ramp): PixelArt {
  const clean = rows.map((row) => row.replaceAll(".", " "));
  const used = new Set(clean.join(""));
  const palette = Object.fromEntries(Object.entries({ k: INK, ...ramp }).filter(([key]) => used.has(key)));
  return { rows: clean, palette };
}

const lines = (drawing: string): string[] => drawing.trim().split(/\s+/);

/** The light comes from the top left, so the other half of a frame is one step darker. */
const SHADE: Record<string, string> = { W: "Y", Y: "o", o: "r" };

/** A whole frame from its top left quarter, whose last row and column are the stretch of the edges. */
function frame(quarter: string, ramp: Ramp): PixelArt {
  const rows = lines(quarter);
  const last = rows.length - 1;
  const size = last * 2 + 1;
  const mirror = (at: number) => (at > last ? size - 1 - at : at);
  return paint(
    Array.from({ length: size }, (_, y) =>
      Array.from({ length: size }, (_, x) => {
        const key = rows[mirror(y)]![mirror(x)]!;
        return x + y >= size ? (SHADE[key] ?? key) : key;
      }).join("")),
    ramp,
  );
}

const THIN = `
  ..oo
  .o..
  o...
  o...
`;

const STEPPED = `
  .kkkkk..
  kYYYYYkk
  kYWWYYoo
  kYWkkkkk
  kYYk....
  kYYk....
  .kok....
  .kok....
`;

const FULL = `
  .kkkkkk...
  kYYYYYYkkk
  kYkkkkYYYY
  kYkWokoooo
  kYkorkkkkk
  kYkkkk....
  kYYok.....
  .kYok.....
  .kYok.....
  .kYok.....
`;

/** The same frame cast thicker, for a whole set. */
const GOLD = `
  .kkkkkkkk...
  kWYYYYYYkkkk
  kYkkkkkkWWWW
  kYkWYokYYYYY
  kYkYokkooooo
  kYkokkkkkkkk
  kYkkkkk.....
  kYkYok......
  kkWYok......
  .kWYok......
  .kWYok......
  .kWYok......
`;

// Locked: the corners a frame would sit on, waiting for it.
const MOUNT_THIN = `
  ..o.
  .o..
  o...
  ....
`;

const MOUNT_STEPPED = `
  ........
  .kkkkk..
  .kooook.
  .kokkk..
  .kok....
  .kok....
  ..k.....
  ........
`;

const MOUNT_FULL = `
  ..........
  .kkkkkkk..
  .kooooook.
  .kokkkkk..
  .kokok....
  .kokkk....
  .kok......
  .kok......
  ..k.......
  ..........
`;

const DIAMOND = lines(`
  ...k...
  ..kWk..
  .kWYok.
  kWYYork
  .kYork.
  ..krk..
  ...k...
`);

const STAR = lines(`
  .....k.....
  ....kWk....
  ....kWk....
  .kkkWYYkkk.
  kWWWWYYYook
  .kYWYYYork.
  ..kWYYok...
  ..kYYkook..
  .kYYk.kork.
  .kkk...kkk.
`);

/** Film strips. The first frame is the one shown when nothing moves. */
const BIG = [
  `....W.... ....W.... ....Y.... ...oWo... WWYWWWYWW ...oWo... ....Y.... ....W.... ....W....`,
  `......... ......... ......... ......... ....W.... ......... ......... ......... .........`,
  `......... ......... ....Y.... ....W.... ..YWWWY.. ....W.... ....Y.... ......... .........`,
  `....Y.... ......... ..o...o.. ......... Y.......Y ......... ..o...o.. ......... ....Y....`,
  `......... ......... ......... ......... ......... ......... ......... ......... .........`,
].map(lines);

const SMALL = [
  `..Y.. ..W.. YWWWY ..W.. ..Y..`,
  `..... ..... ..W.. ..... .....`,
  `..... ..Y.. .YWY. ..Y.. .....`,
  `..o.. ..... o...o ..... ..o..`,
  `..... ..... ..... ..... .....`,
].map(lines);

const strip = (frames: readonly string[][]): string[] =>
  frames[0]!.map((_, y) => frames.map((rows) => rows[y]!).join(""));

/** A slanted band of light, two rows per step like a reflection on a 16-bit title screen. */
const GLINT: string[] = Array.from({ length: 40 }, (_, y) => {
  const at = 20 - Math.ceil(y / 2);
  return `${".".repeat(at)}WWWWW.WW${".".repeat(20 - at)}`;
});

/** Sixteen rays, thinning out into a checkerboard. The second drawing sits between the first's rays. */
const rays = (turn: number): string[] =>
  Array.from({ length: 40 }, (_, y) =>
    Array.from({ length: 40 }, (_, x) => {
      const radius = Math.hypot(x - 19.5, y - 19.5);
      const ray = Math.floor((Math.atan2(y - 19.5, x - 19.5) / (2 * Math.PI)) * 32 + 32 + turn + 0.5) % 2;
      if (ray === 0 || radius > 20) return ".";
      if (radius > 18) return (x + y * 2) % 4 === 0 ? "r" : ".";
      return radius > 15 ? ((x + y) % 2 ? "r" : ".") : radius > 13 ? ((x + y) % 2 ? "r" : "o") : "o";
    }).join(""));

export const drawings: Readonly<Record<string, PixelArt>> = {
  "frame-uncommon": frame(THIN, RAMPS.uncommon),
  "frame-rare": frame(STEPPED, RAMPS.rare),
  "frame-epic": frame(STEPPED, RAMPS.epic),
  "frame-legendary": frame(FULL, RAMPS.legendary),
  "frame-completed": frame(GOLD, RAMPS.gold),
  "mount-uncommon": frame(MOUNT_THIN, RAMPS.uncommon),
  "mount-rare": frame(MOUNT_STEPPED, RAMPS.rare),
  "mount-epic": frame(MOUNT_STEPPED, RAMPS.epic),
  "mount-legendary": frame(MOUNT_FULL, RAMPS.legendary),
  "crest-legendary": paint(DIAMOND, RAMPS.legendary),
  "crest-completed": paint(STAR, RAMPS.gold),
  "spark-big-legendary": paint(strip(BIG), RAMPS.legendary),
  "spark-small-legendary": paint(strip(SMALL), RAMPS.legendary),
  "spark-big-gold": paint(strip(BIG), RAMPS.gold),
  "spark-small-gold": paint(strip(SMALL), RAMPS.gold),
  "rays-a": paint(rays(0), RAMPS.gold),
  "rays-b": paint(rays(1), RAMPS.gold),
  glint: paint(GLINT, RAMPS.gold),
};
