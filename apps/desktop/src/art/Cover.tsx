import { PixelSvg } from "@unlockd/ui";
import { memo, useState, type SyntheticEvent } from "react";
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

/** Wider than this, cutting a box to the shape of a cover would leave half of it out. */
const NARROW = 0.85;

/** The game's own cover, its box, or a painted one with its name on it. Decorative: the name is written nearby. */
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
  const image = unbroken(src);
  return (
    <span className={`cover ${className}`} data-cover={spot} aria-hidden="true">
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
      ) : (
        <Box key={boxart} name={name} src={unbroken(boxart)} onBroken={setBroken} />
      )}
    </span>
  );
});

/** Painted until the photograph is here. A box that lies down is shown whole, over a blur of itself. */
function Box({ name, src, onBroken }: { name: string; src: string | null; onBroken: (url: string) => void }) {
  const [fit, setFit] = useState<"cover" | "contain" | null>(null);
  const measure = ({ currentTarget: { naturalWidth, naturalHeight } }: SyntheticEvent<HTMLImageElement>) =>
    setFit(naturalWidth / naturalHeight > NARROW ? "contain" : "cover");
  return (
    <>
      {src && fit ? null : (
        <>
          <PixelSvg art={paintScene(name, "cover")} preserveAspectRatio="xMidYMid slice" />
          <span className="cover__name" style={{ background: paintScene(name, "cover").band, fontSize: `${nameSize(name)}cqw` }}>{name}</span>
        </>
      )}
      {src && fit === "contain" ? <img className="cover__blur" src={src} alt="" draggable={false} /> : null}
      {src ? (
        <img
          className="cover__box" src={src} alt="" loading="lazy" decoding="async" draggable={false}
          data-fit={fit ?? undefined} onLoad={measure} onError={() => onBroken(src)}
        />
      ) : null}
    </>
  );
}

/** The wide picture behind a game's heading: its own, a moment of the game, or a painted one. */
export const Hero = memo(function Hero({ name, src, screenshot = null, className = "" }: {
  name: string; src: string | null; screenshot?: string | null; className?: string;
}) {
  const [unbroken, setBroken] = useUnbroken();
  const [shown, setShown] = useState<string | null>(null);
  const image = unbroken(src);
  const shot = image ? null : unbroken(screenshot);
  return (
    <span className={`hero ${className}`} aria-hidden="true">
      {image ? (
        <img src={image} alt="" decoding="async" draggable={false} onError={() => setBroken(image)} />
      ) : shot && shown === shot ? null : (
        <PixelSvg art={paintScene(name, "wide")} preserveAspectRatio="xMidYMid slice" />
      )}
      {shot ? (
        <img
          className="hero__shot" src={shot} alt="" decoding="async" draggable={false}
          data-shown={shown === shot ? "" : undefined} onLoad={() => setShown(shot)} onError={() => setBroken(shot)}
        />
      ) : null}
    </span>
  );
});
