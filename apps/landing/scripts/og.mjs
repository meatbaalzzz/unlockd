// Draws public/og-en.png and public/og-es.png from the built site. Run it by hand after
// changing the level or the headline: npm run build, then
//   PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node scripts/og.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const sharp = createRequire(import.meta.url)("sharp");
const root = fileURLToPath(new URL("..", import.meta.url));
const data = (path, type) => `data:${type};base64,${readFileSync(root + path).toString("base64")}`;
const font = readdirSync(`${root}dist/_astro`).find((name) => /^archivo-latin-wdth.*woff2$/.test(name));

const page = (title) => `<!doctype html><style>
  @font-face { font-family: A; src: url(${data(`dist/_astro/${font}`, "font/woff2")}); font-weight: 100 900; font-stretch: 62% 125%; }
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; position: relative; overflow: hidden; background: #14161b; color: #ece8df; font-family: A; }
  .scene { position: absolute; inset: auto 0 0; height: 450px; background-size: 1680px 450px; background-position: -204px 100%; image-rendering: pixelated; }
  .open { clip-path: inset(177px 0 0); }
  .edge { position: absolute; inset: 354px 0 auto; height: 3px; background: #f8f4e6; }
  h1 { position: absolute; left: 56px; top: 104px; width: 1088px; font-size: 68px; line-height: 1; letter-spacing: -.02em; font-weight: 800; font-stretch: 125%; text-wrap: balance; }
  .brand { position: absolute; left: 56px; top: 38px; display: flex; gap: 14px; align-items: center; font-size: 30px; font-weight: 800; font-stretch: 125%; }
  .brand img { width: 38px; border-radius: 5px; }
</style>
<div class="scene" style="background-image:url(${data("dist/level-locked.png", "image/png")})"></div>
<div class="scene open" style="background-image:url(${data("dist/level.png", "image/png")})"></div>
<div class="edge"></div>
<div class="brand"><img src="${data("public/favicon.svg", "image/svg+xml")}">Unlockd</div>
<h1>${title}</h1>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [lang, title] of [
  ["en", "Achievements for games that left the emulator."],
  ["es", "Logros para los juegos que salieron del emulador."],
]) {
  await tab.setContent(page(title));
  await tab.evaluate(() => document.fonts.ready);
  const png = await sharp(await tab.screenshot()).png({ palette: true, colours: 128, effort: 10 }).toBuffer();
  writeFileSync(`${root}public/og-${lang}.png`, png);
  console.log(`og-${lang}.png`, png.length);
}
await browser.close();
