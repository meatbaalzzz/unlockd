// Writes assets/icon/icon.svg and the PNG sizes from src/brand/mark.ts. No native tools needed.
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const load = async (file) => (await runnerImport(`${root}${file}`)).module;
const { MARK } = await load("src/brand/mark.ts");
const { toPaths } = await load("src/badges/pixels.ts");

const GRID = MARK.rows.length;
const RADIUS = 2; // in grid cells: the 4 px corner of a 32 px badge
const out = (name) => `${root}assets/icon/${name}`;

writeFileSync(
  out("icon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}"><clipPath id="r"><rect width="${GRID}" height="${GRID}" rx="${RADIUS}"/></clipPath>` +
    `<g clip-path="url(#r)" shape-rendering="crispEdges">${toPaths(MARK).map(({ fill, d }) => `<path fill="${fill}" d="${d}"/>`).join("")}</g></svg>\n`,
);

for (const size of [32, 128, 256, 512]) writeFileSync(out(`${size}.png`), png(size));

function coverage(px, py, size) {
  const r = (RADIUS / GRID) * size;
  let hits = 0;
  for (let i = 0; i < 16; i++) {
    const x = px + ((i % 4) + 0.5) / 4;
    const y = py + (Math.floor(i / 4) + 0.5) / 4;
    const dx = Math.max(r - x, x - (size - r), 0);
    const dy = Math.max(r - y, y - (size - r), 0);
    if (dx * dx + dy * dy <= r * r) hits++;
  }
  return Math.round((hits / 16) * 255);
}

function png(size) {
  const cell = size / GRID;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  let at = 0;
  for (let y = 0; y < size; y++) {
    raw[at++] = 0;
    for (let x = 0; x < size; x++) {
      const colour = Number.parseInt(MARK.palette[MARK.rows[Math.floor(y / cell)][Math.floor(x / cell)]].slice(1), 16);
      raw[at++] = colour >> 16;
      raw[at++] = (colour >> 8) & 255;
      raw[at++] = colour & 255;
      raw[at++] = coverage(x, y, size);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}
