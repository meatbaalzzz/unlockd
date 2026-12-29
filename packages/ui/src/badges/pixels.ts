/** A pixel drawing: rows of single-character keys, each declared in the palette. */
export interface PixelArt {
  readonly rows: readonly string[];
  readonly palette: Readonly<Record<string, string>>;
}

export interface PixelPath {
  readonly fill: string;
  readonly d: string;
}

/** Key that is always transparent, in every drawing. */
export const EMPTY = " ";

const cache = new WeakMap<PixelArt, readonly PixelPath[]>();

/** Merges each colour into one SVG path made of horizontal runs. Cached per drawing. */
export function toPaths(art: PixelArt): readonly PixelPath[] {
  const hit = cache.get(art);
  if (hit) return hit;
  const byKey = new Map<string, string>();
  art.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x] as string;
      let end = x + 1;
      while (end < row.length && row[end] === key) end++;
      if (key !== EMPTY) {
        byKey.set(key, `${byKey.get(key) ?? ""}M${x} ${y}h${end - x}v1h${x - end}z`);
      }
      x = end;
    }
  });
  const paths = [...byKey].map(([key, d]) => ({ fill: art.palette[key] ?? "none", d }));
  cache.set(art, paths);
  return paths;
}

export function sizeOf(art: PixelArt): { width: number; height: number } {
  return { width: art.rows[0]?.length ?? 0, height: art.rows.length };
}

/** Returns a list of problems. Empty means the drawing is sound. */
export function validateArt(art: PixelArt, square = false): string[] {
  const problems: string[] = [];
  const { width, height } = sizeOf(art);
  if (square && width !== height) problems.push(`not square: ${width}x${height}`);
  const used = new Set<string>();
  art.rows.forEach((row, y) => {
    if (row.length !== width) problems.push(`row ${y} is ${row.length} wide, expected ${width}`);
    for (const key of row) used.add(key);
  });
  used.delete(EMPTY);
  for (const key of used) if (!(key in art.palette)) problems.push(`undeclared key "${key}"`);
  for (const key of Object.keys(art.palette)) if (!used.has(key)) problems.push(`unused key "${key}"`);
  return problems;
}

/** A standalone SVG document, used for data URIs, files and border images. */
export function toSvg(art: PixelArt, scale = 4, grey = false): string {
  const { width, height } = sizeOf(art);
  const body = toPaths(art)
    .map(({ fill, d }) => `<path fill="${grey ? toGrey(fill) : fill}" d="${d}"/>`)
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" ` +
    `viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">${body}</svg>`
  );
}

export function toDataUri(art: PixelArt, scale = 4, grey = false): string {
  return `data:image/svg+xml,${encodeURIComponent(toSvg(art, scale, grey))}`;
}

/** The locked look: luminance only, darkened and flattened so colour reads as the reward. */
export function toGrey(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const luma = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  const v = Math.round(32 + 124 * luma);
  const part = (c: number) => Math.min(255, c).toString(16).padStart(2, "0");
  return `#${part(v)}${part(v + 1)}${part(v + 6)}`;
}
