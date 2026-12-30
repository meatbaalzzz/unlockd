import { PixelSvg } from "@unlockd/ui";
import { memo, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { Pictures } from "../client/types";
import { paintScene } from "./scene";

/** In hundredths of the cover's width, so that the longest word stays in one piece. */
function nameSize(name: string): number {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length));
  return Math.max(6.5, Math.min(name.length > 22 ? 9.6 : 11.5, 116 / longest));
}

/** Those that could not be read. The next best takes their place. */
function useUnbroken(): [(url: string | null | undefined) => string | null, (url: string) => void] {
  const [broken, setBroken] = useState<readonly string[]>([]);
  return [(url) => (url && !broken.includes(url) ? url : null), (url) => setBroken((now) => [...now, url])];
}

/** The shape of a cover, and how far from it a box may be and still be cut to it. */
const COVER = 2 / 3;
const NARROW = 0.78;

/** The shape of each box already seen, so that it has its place from the first moment. */
const shapes = new Map<string, number>();

/**
 * The game's own cover, its box, or a painted one with its name on it. A box that does not stand like
 * a cover keeps its own shape: `data-box` says so, and the page decides how large it may be.
 * Decorative: the name is written nearby.
 */
export const Cover = memo(function Cover({ name, src, boxart = null, spot, className = "" }: {
  name: string;
  src: string | null;
  /** The photograph of its box, for a game without a cover. */
  boxart?: string | null;
  /** Its name for the covers that travel from page to page: see `nav.tsx`. */
  spot?: string;
  className?: string;
}) {
  const [unbroken, setBroken] = useUnbroken();
  const [, setSeen] = useState<string | null>(null);
  const image = unbroken(src);
  const box = image ? null : unbroken(boxart);
  const shape = box ? shapes.get(box) : undefined;
  const own = shape !== undefined && shape > NARROW ? shape : null;
  const measure = ({ currentTarget: { naturalWidth, naturalHeight } }: SyntheticEvent<HTMLImageElement>) => {
    if (!box) return;
    shapes.set(box, naturalWidth / naturalHeight || COVER);
    setSeen(box);
  };
  return (
    <span
      className={`cover ${className}`} data-cover={spot} data-box={own ? (own > 1.2 ? "lying" : "square") : undefined} aria-hidden="true"
      // As much picture as a cover has: a lower box is wider.
      style={own ? { "--shape": own, "--wide": Math.sqrt(own / COVER) } as CSSProperties : undefined}
    >
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          data-pixelated={image.startsWith("data:image/svg") ? "" : undefined}
          onError={() => setBroken(image)}
        />
      ) : null}
      {!image && shape === undefined ? (
        <>
          <PixelSvg art={paintScene(name, "cover")} preserveAspectRatio="xMidYMid slice" />
          <span className="cover__name" style={{ background: paintScene(name, "cover").band, fontSize: `${nameSize(name)}cqw` }}>{name}</span>
        </>
      ) : null}
      {box ? (
        <img
          key={box} className="cover__box" src={box} alt="" loading="lazy" decoding="async" draggable={false}
          data-waiting={shape === undefined ? "" : undefined} onLoad={measure} onError={() => setBroken(box)}
        />
      ) : null}
    </span>
  );
});

/** Enough to go from one side to the other of a very wide window. */
const STRIPS = [0, 1, 2, 3, 4];

/**
 * The wide picture behind a game's heading: its own, a strip of its screens, or a painted one. The
 * screens of these consoles are a few hundred pixels wide: whole and side by side they stay sharp.
 */
export const Hero = memo(function Hero({ name, src, pictures = null, className = "" }: {
  name: string; src: string | null; pictures?: Pictures | null; className?: string;
}) {
  const [unbroken, setBroken] = useUnbroken();
  const [here, setHere] = useState<readonly string[]>([]);
  const image = unbroken(src);
  const screens = image ? [] : [pictures?.screenshot_url, pictures?.title_url].map(unbroken).filter((url) => url !== null);
  const ready = screens.length > 0 && screens.every((url) => here.includes(url));
  return (
    <span className={`hero ${className}`} aria-hidden="true">
      {image ? (
        <img src={image} alt="" decoding="async" draggable={false} onError={() => setBroken(image)} />
      ) : ready ? null : (
        <PixelSvg art={paintScene(name, "wide")} preserveAspectRatio="xMidYMid slice" />
      )}
      {screens.length > 0 ? (
        <span className="hero__strip" data-waiting={ready ? undefined : ""}>
          {STRIPS.flatMap((n) => screens.map((url) => (
            <img
              key={`${n} ${url}`} src={url} alt="" decoding="async" draggable={false} data-again={n > 0 ? "" : undefined}
              onLoad={n > 0 ? undefined : () => setHere((now) => [...now, url])} onError={n > 0 ? undefined : () => setBroken(url)}
            />
          )))}
        </span>
      ) : null}
    </span>
  );
});
