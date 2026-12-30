import { PixelSvg } from "@unlockd/ui";
import { memo, useState } from "react";
import { paintScene } from "./scene";

/** In hundredths of the cover's width, so that the longest word stays in one piece. */
function nameSize(name: string): number {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length));
  return Math.max(6.5, Math.min(name.length > 22 ? 9.6 : 11.5, 116 / longest));
}

/** The game's own cover, or a painted one with its name on it. Decorative: the name is written nearby. */
export const Cover = memo(function Cover({ name, src, spot, className = "" }: {
  name: string;
  src: string | null;
  /** Its name for the covers that travel from page to page: see `nav.tsx`. */
  spot?: string;
  className?: string;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const image = src && src !== broken ? src : null;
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
        <>
          <PixelSvg art={paintScene(name, "cover")} preserveAspectRatio="xMidYMid slice" />
          <span className="cover__name" style={{ background: paintScene(name, "cover").band, fontSize: `${nameSize(name)}cqw` }}>{name}</span>
        </>
      )}
    </span>
  );
});

/** The wide picture behind a game's heading. */
export const Hero = memo(function Hero({ name, src, className = "" }: { name: string; src: string | null; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const image = src && src !== broken ? src : null;
  return (
    <span className={`hero ${className}`} aria-hidden="true">
      {image ? (
        <img src={image} alt="" decoding="async" draggable={false} onError={() => setBroken(image)} />
      ) : (
        <PixelSvg art={paintScene(name, "wide")} preserveAspectRatio="xMidYMid slice" />
      )}
    </span>
  );
});
