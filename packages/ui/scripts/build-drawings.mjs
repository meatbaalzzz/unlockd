// Writes src/rarity/art/*.svg from src/rarity/drawings.ts, for the CSS that frames and animates them.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const load = async (file) => (await runnerImport(`${root}${file}`)).module;
const { drawings } = await load("src/rarity/drawings.ts");
const { toSvg } = await load("src/badges/pixels.ts");

const dir = `${root}src/rarity/art/`;
mkdirSync(dir, { recursive: true });
for (const file of readdirSync(dir)) rmSync(dir + file);
for (const [name, art] of Object.entries(drawings)) writeFileSync(`${dir}${name}.svg`, `${toSvg(art, 8)}\n`);
