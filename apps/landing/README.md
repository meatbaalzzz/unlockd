# Landing

Static Astro site, served by GitHub Pages at `/unlockd/`. Things you would not guess:

- **There is a release now.** Set `DOWNLOAD_URL` in `src/config.ts`. Buttons, the note under
  them and the structured data follow.
- **What works today** is the `rows` list in `src/i18n/en.ts` and `es.ts`. The second value
  (`built`, `progress`, `next`, `no`) also decides whether the badge is in colour.
- **The level** is `src/level/`. `world.ts` paints it, `game.ts` moves it, `watcher.ts` hands out
  achievements by reading 32 bytes of RAM and nothing else. `level.png` and `level-locked.png`
  are drawn from the same code at build time and must match the first frame of the canvas.
- **The social images** in `public/og-*.png` are committed. Redraw them with `scripts/og.mjs`
  after changing the level or the headline.
- **The pictures of the repository's README** are in `.github/readme/`. `node scripts/readme.mjs`
  redraws them from the level, except `themes.*`, which are a recording of the notifications.
- `robots.txt` is only read at the root of a domain, so it starts to matter with a custom one.
