import type { CSSProperties, HTMLAttributes } from "react";
import { getBadge, type BadgeId } from "./data";
import type { PixelArt } from "./pixels";
import { PixelSvg } from "./PixelSvg";
import "./badge.css";

export interface BadgeSource {
  /** One of our own drawings. */
  id?: BadgeId | undefined;
  /** A drawing passed directly. Prefer it over `id` where bundle size matters. */
  art?: PixelArt | undefined;
  /** An image, usually a RetroAchievements badge. */
  src?: string | null | undefined;
  /** The locked image. Without it, `src` is shown in grey. */
  lockedSrc?: string | null | undefined;
}

export interface BadgeProps extends BadgeSource, Omit<HTMLAttributes<HTMLSpanElement>, "id"> {
  locked?: boolean;
  /** Any CSS length, or a number of pixels. */
  size?: number | string;
  /** Leave empty when the title is written next to the badge. */
  alt?: string;
  loading?: "lazy" | "eager";
}

export function Badge({
  id, art, src, lockedSrc, locked = false, size = 64, alt = "", loading = "lazy", className, style, ...rest
}: BadgeProps) {
  const drawing = art ?? (id ? getBadge(id) : null);
  const useLockedImage = locked && Boolean(lockedSrc);
  const image = useLockedImage ? lockedSrc : src;
  const length = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      {...rest}
      className={className ? `u-badge ${className}` : "u-badge"}
      style={{ ...style, "--badge-size": length } as CSSProperties}
    >
      {drawing ? (
        <PixelSvg art={drawing} grey={locked} aria-label={alt || undefined} />
      ) : image ? (
        <img
          src={image}
          alt={alt}
          loading={loading}
          decoding="async"
          draggable={false}
          data-grey={locked && !useLockedImage ? "" : undefined}
          data-pixelated={image.startsWith("data:image/svg") ? "" : undefined}
        />
      ) : null}
    </span>
  );
}
