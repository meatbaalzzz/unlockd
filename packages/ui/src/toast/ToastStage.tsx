import "./toast.css";
import { useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore, type Ref } from "react";
import type { Corner, Lang, Toast, ToastTheme } from "../types";
import { toastSentence } from "./copy";
import { holdFor, PlayQueue } from "./queue";
import type { Align, Edge } from "./theme";
import { UnlockToast } from "./UnlockToast";

export interface ToastStageHandle {
  /** Shows the toast now, or after the ones ahead of it. */
  push(toast: Toast): void;
  /** Removes everything at once, without exit animations. */
  clear(): void;
}

export interface ToastStageProps {
  ref?: Ref<ToastStageHandle>;
  position: Corner;
  theme: ToastTheme;
  opacity?: number;
  scale?: number;
  durationMs?: number;
  sound?: boolean;
  /** From 0 to 1. */
  volume?: number;
  lang?: Lang;
  /** Pixels between the toast and the edges. */
  margin?: number;
  /** Fill the viewport instead of the nearest positioned ancestor. */
  viewport?: boolean;
  /** True when something is showing or waiting. The overlay uses it to hide its window. */
  onActiveChange?: (active: boolean) => void;
  /** A toast starts to play, and its sound with it. */
  onStart?: (toast: Toast) => void;
}

interface Item {
  readonly key: number;
  readonly toast: Toast;
}

export function parseCorner(corner: Corner): { edge: Edge; align: Align } {
  const [edge, align] = corner.split("-") as [Edge, Align];
  return { edge, align };
}

const nothing = (): null => null;

/** Places toasts in one of the six corners and plays them one at a time. */
export function ToastStage({
  ref, position, theme, opacity, scale, durationMs = 5000, sound, volume, lang = "en",
  margin = 24, viewport = false, onActiveChange, onStart,
}: ToastStageProps) {
  const [queue] = useState(() => new PlayQueue<Item>());
  const serial = useRef(0);
  const current = useSyncExternalStore(queue.subscribe, () => queue.current, nothing);
  const { edge, align } = parseCorner(position);

  useImperativeHandle(ref, () => ({
    push: (toast) => queue.push({ key: ++serial.current, toast }),
    clear: () => queue.clear(),
  }), [queue]);

  const starts = useRef(onStart);
  starts.current = onStart;
  useEffect(() => {
    if (current) starts.current?.(current.toast);
  }, [current]);

  const active = current !== null;
  const report = useRef(onActiveChange);
  report.current = onActiveChange;
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current === active) return;
    reported.current = active;
    report.current?.(active);
  }, [active]);

  return (
    <div
      className="ut-stage"
      data-edge={edge}
      data-align={align}
      data-viewport={viewport ? "" : undefined}
      style={{ ["--stage-margin" as string]: `${margin}px` }}
    >
      <span className="ut-stage__status" role="status">
        {current ? toastSentence(current.toast, lang) : ""}
      </span>
      {current ? (
        <StagedToast
          key={current.key}
          toast={current.toast}
          theme={theme}
          edge={edge}
          align={align}
          lang={lang}
          durationMs={holdFor(durationMs, queue.waiting)}
          onDone={() => queue.finish(current)}
          {...(opacity === undefined ? {} : { opacity })}
          {...(scale === undefined ? {} : { scale })}
          {...(sound === undefined ? {} : { sound })}
          {...(volume === undefined ? {} : { volume })}
        />
      ) : null}
    </div>
  );
}

/** Keeps the theme it started with, so changing settings never cuts a toast in half. */
function StagedToast(props: Omit<Parameters<typeof UnlockToast>[0], "play" | "decorative" | "ref">) {
  const [theme] = useState(props.theme);
  return <UnlockToast {...props} theme={theme} play decorative />;
}
