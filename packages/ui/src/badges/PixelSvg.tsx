import { memo, type SVGProps } from "react";
import { sizeOf, toGrey, toPaths, type PixelArt } from "./pixels";

export interface PixelSvgProps extends Omit<SVGProps<SVGSVGElement>, "viewBox"> {
  art: PixelArt;
  grey?: boolean;
}

/** Draws a pixel grid as a crisp inline SVG. Decorative unless given a label. */
export const PixelSvg = memo(function PixelSvg({ art, grey = false, ...rest }: PixelSvgProps) {
  const { width, height } = sizeOf(art);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      shapeRendering="crispEdges"
      aria-hidden={rest["aria-label"] ? undefined : true}
      role={rest["aria-label"] ? "img" : undefined}
      {...rest}
    >
      {toPaths(art).map(({ fill, d }) => (
        <path key={fill + d.slice(0, 8)} fill={grey ? toGrey(fill) : fill} d={d} />
      ))}
    </svg>
  );
});
