import type { FC } from "react";
import type { Lang, Toast } from "../types";

export type Edge = "top" | "bottom";
export type Align = "left" | "center" | "right";

export interface ToastViewProps {
  toast: Toast;
  lang: Lang;
}

export interface TimelineContext {
  toast: Toast;
  /** Elements marked `data-part="name"` inside this toast. */
  part(name: string): Element[];
  /** -1 when the toast lives at the top of the screen, 1 at the bottom. */
  dir: -1 | 1;
  align: Align;
  /** Seconds the toast will rest before it leaves. */
  hold: number;
  /** Registers something to put back when the run ends early. GSAP undoes styles by itself. */
  undo(restore: () => void): void;
}

/** How many extra times a `step`-second blink fits in the hold. Odd, so a yoyo ends where it began. */
export function blinks(hold: number, step: number, most: number): number {
  const fits = Math.min(most, Math.floor((hold - 0.1) / step) - 1);
  return Math.max(1, fits % 2 === 0 ? fits - 1 : fits);
}

export interface ToastThemeModule {
  View: FC<ToastViewProps>;
  /**
   * From nothing to the resting pose. A "ready" label marks where the hold starts when
   * something keeps moving after everything is readable, such as a blinking cursor.
   */
  enter(context: TimelineContext): gsap.core.Timeline;
  /** From the resting pose to nothing. */
  exit(context: TimelineContext): gsap.core.Timeline;
}
