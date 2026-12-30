import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Badge, type BadgeProps } from "../badges/Badge";
import { BadgeUnlock, type BadgeUnlockHandle } from "../badges/BadgeUnlock";
import { loop } from "../motion/loops";
import { Sparkles } from "./Sparkles";
import type { Tier } from "./tier";
import "./rarity.css";

export interface RarityBadgeProps extends Omit<BadgeProps, "size"> {
  /** From `tierOf`. Null when nobody knows, which looks like common. */
  tier: Tier | null;
  /** Pixels, because a frame is only sharp on whole ones. It overhangs by about a tenth. */
  size?: number;
  /** False keeps glints and sparkles on their still frame, for lists and small print. */
  animated?: boolean;
  /** Plays the unlock on mount, and closes the frame when the colour has settled. */
  play?: boolean;
}

/** CSS pixels per pixel of the drawings. */
export const pixelFor = (size: number): number => Math.max(1, Math.round(size / 32));

/** A badge dressed for how rare it is. Locked ones only show the corners the frame would sit on. */
export function RarityBadge({
  tier, size = 64, locked = false, animated = true, play = false, className, style, id, art, src, lockedSrc, alt, loading, ...rest
}: RarityBadgeProps) {
  const root = useRef<HTMLSpanElement>(null);
  const unlock = useRef<BadgeUnlockHandle>(null);
  const [playing, setPlaying] = useState(play);
  const dressed = !locked && !playing;

  useEffect(() => {
    if (!play) return;
    let current = true;
    void unlock.current?.play().then(() => current && setPlaying(false));
    return () => void (current = false);
  }, [play]);

  useEffect(() => {
    if (tier === "epic" && dressed && animated && root.current) return loop(root.current);
  }, [tier, dressed, animated]);

  const badge = { id, art, src, lockedSrc, alt, ...(loading ? { loading } : {}), size: "100%" };
  return (
    <span
      {...rest}
      ref={root}
      className={className ? `u-rarity ${className}` : "u-rarity"}
      data-tier={tier ?? undefined}
      data-locked={dressed ? undefined : ""}
      data-played={play && !playing ? "" : undefined}
      style={{ ...style, "--size": `${size}px`, "--u": `${pixelFor(size)}px` } as CSSProperties}
    >
      {play && !locked ? <BadgeUnlock {...badge} ref={unlock} unlocked={!playing} /> : <Badge {...badge} locked={locked} />}
      {tier === "legendary" && dressed ? <Sparkles pixel={pixelFor(size)} still={!animated} /> : null}
    </span>
  );
}
