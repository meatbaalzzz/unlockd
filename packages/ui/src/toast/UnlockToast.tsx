import "./toast.css"; // before the themes, which override it
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useImperativeHandle, useRef, type CSSProperties, type Ref } from "react";
import { withMotion } from "../motion/motion";
import type { Lang, Toast, ToastTheme } from "../types";
import { toastSentence } from "./copy";
import { playCue } from "./sound";
import type { Align, Edge } from "./theme";
import { THEMES } from "./themes";

export type PlayResult = "finished" | "interrupted";

export interface UnlockToastHandle {
  /**
   * Plays enter, hold and exit. Safe to call at any time: a run in progress is cut short and
   * its promise resolves with "interrupted". The promise never rejects.
   */
  play(): Promise<PlayResult>;
  /** Stops at once and returns to the resting pose. */
  stop(): void;
  /** The running timeline, for scrubbing or tests. Null when nothing plays. */
  timeline(): gsap.core.Timeline | null;
}

export interface UnlockToastProps {
  ref?: Ref<UnlockToastHandle>;
  theme: ToastTheme;
  toast: Toast;
  /** Background only, 0.3 to 1. Text never fades: it gains an outline instead. */
  opacity?: number;
  scale?: number;
  /** Milliseconds between the end of the entrance and the start of the exit. */
  durationMs?: number;
  sound?: boolean;
  /** From 0 to 1. */
  volume?: number;
  lang?: Lang;
  /** Which way it comes and goes. `<ToastStage>` sets these from the corner. */
  edge?: Edge;
  align?: Align;
  /** Plays on mount and again whenever the toast or theme changes. */
  play?: boolean;
  /** Plays the entrance and stays. For previews and pickers. */
  stay?: boolean;
  /** Called after a run finishes. Not called when it is interrupted. */
  onDone?: (() => void) | undefined;
  /** Hides it from assistive technology, when something else announces it. */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
}

export const clampOpacity = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0.3, value)) : 0.92;

/** One notification in one of the six themes. At rest it shows its final pose. */
export function UnlockToast({
  ref, theme, toast, opacity = 0.92, scale = 1, durationMs = 5000, sound = false, volume, lang = "en",
  edge = "top", align = "left", play = false, stay = false, onDone, decorative = false,
  className, style,
}: UnlockToastProps) {
  const root = useRef<HTMLDivElement>(null);
  const active = useRef<{ stop(): void; timeline: gsap.core.Timeline | null } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const loudness = useRef(volume);
  loudness.current = volume;

  const stop = () => active.current?.stop();

  const run = (): Promise<PlayResult> => {
    stop();
    const element = root.current;
    if (!element) return Promise.resolve("interrupted");

    return new Promise((resolve) => {
      let settled = false;
      let silence = () => {};
      const restores: (() => void)[] = [];
      const settle = (result: PlayResult) => {
        if (settled) return;
        settled = true;
        resolve(result);
        if (result === "finished") done.current?.();
      };
      const entry: NonNullable<typeof active.current> = { stop: () => {}, timeline: null };
      active.current = entry;

      const media = withMotion(element, (reduced) => {
        const context = {
          toast,
          align,
          hold: Math.max(0, durationMs) / 1000,
          dir: edge === "bottom" ? (1 as const) : (-1 as const),
          undo: (restore: () => void) => void restores.push(restore),
          part: (name: string) => [...element.querySelectorAll(`[data-part~="${name}"]`)],
        };
        const tl = gsap.timeline({ onComplete: () => settle("finished") });
        entry.timeline = tl;
        tl.set(element, { visibility: "visible" }, 0);
        if (sound) tl.call(() => { silence = playCue(theme, loudness.current); }, [], 0);

        if (reduced) {
          tl.fromTo(element, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none" }, 0);
          if (!stay) tl.to(element, { opacity: 0, duration: 0.12, ease: "none" }, 0.12 + context.hold);
        } else {
          const entrance = THEMES[theme].enter(context);
          tl.add(entrance, 0);
          const ready = entrance.labels["ready"] ?? entrance.duration();
          if (!stay) tl.add(THEMES[theme].exit(context), ready + context.hold);
        }
        if (stay) return;
        tl.set(element, { visibility: "hidden" });
      });

      entry.stop = () => {
        if (active.current === entry) active.current = null;
        silence();
        media.revert();
        for (const restore of restores) restore();
        settle("interrupted");
      };
    });
  };

  useImperativeHandle(ref, () => ({ play: run, stop, timeline: () => active.current?.timeline ?? null }));

  useGSAP(
    () => {
      if (play) void run();
      return stop;
    },
    { dependencies: [play, theme, JSON.stringify(toast)], revertOnUpdate: true },
  );

  const { View } = THEMES[theme];
  return (
    <div
      ref={root}
      className={className ? `ut ${className}` : "ut"}
      data-theme={theme}
      data-kind={toast.kind}
      style={{
        ...style,
        zoom: scale === 1 ? undefined : scale,
        visibility: play ? "hidden" : undefined,
        ["--ut-opacity" as string]: clampOpacity(opacity),
      }}
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": toastSentence(toast, lang) })}
    >
      <View toast={toast} lang={lang} />
    </div>
  );
}
