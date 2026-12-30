import { tauri, type TauriGlobal } from "../client/tauri";
import type { Challenge, Corner, Settings, Toast } from "../client/types";

/** A window around a page: a layer over the game that exists only while something shows. */
export interface Layer {
  show(width: number, height: number, position: Corner): Promise<void>;
  hide(): void;
}

/** The layer with the notifications. */
export interface Host extends Layer {
  listen(on: { settings(settings: Settings): void; toast(toast: Toast): void }): Promise<void>;
  /** From now on the daemon may send. Settings always come before the first toast. */
  ready(): void;
  /** A sound starts now. The daemon turns the game down meanwhile, if you want it to. */
  sounding(ms: number): void;
}

/** Where the notifications are showing, with the margin around them. */
export interface ToastArea {
  position: Corner;
  width: number;
  height: number;
}

/** The layer with the challenges in progress. */
export interface ChallengesHost extends Layer {
  listen(on: {
    settings(settings: Settings): void;
    challenges(challenges: Challenge[]): void;
    toastArea(area: ToastArea | null): void;
  }): Promise<void>;
  ready(): void;
}

function layer({ core }: TauriGlobal): Layer {
  return {
    show: (width, height, position) => core.invoke("overlay_show", { width, height, position }),
    hide: () => void core.invoke("overlay_hide"),
  };
}

export function tauriHost(): Host | null {
  const native = tauri();
  if (!native) return null;
  const { core, event } = native;
  return {
    ...layer(native),
    async listen(on) {
      await event.listen<Settings>("settings", ({ payload }) => on.settings(payload));
      await event.listen<Toast>("toast", ({ payload }) => on.toast(payload));
    },
    ready: () => void core.invoke("overlay_ready"),
    sounding: (ms) => void core.invoke("overlay_sounding", { ms: Math.round(ms) }),
  };
}

export function tauriChallengesHost(): ChallengesHost | null {
  const native = tauri();
  if (!native) return null;
  const { core, event } = native;
  return {
    ...layer(native),
    async listen(on) {
      await event.listen<Settings>("settings", ({ payload }) => on.settings(payload));
      await event.listen<Challenge[] | null>("challenges", ({ payload }) => on.challenges(payload ?? []));
      await event.listen<ToastArea | null>("toast-area", ({ payload }) => on.toastArea(payload));
    },
    ready: () => void core.invoke("challenges_ready"),
  };
}

/** Pixels around what shows: its distance from the edge of the screen, and room for its shadow. */
export const MARGIN = 24;

/** Waits for a painted frame of the new size, which only comes once the window is on screen, but not forever. */
export function visible(width: number, height = 0): Promise<void> {
  return new Promise((resolve) => {
    const limit = performance.now() + 600;
    const giveUp = setTimeout(resolve, 600);
    const look = () => {
      if ((innerWidth >= width && innerHeight >= height) || performance.now() > limit) {
        clearTimeout(giveUp);
        resolve();
      } else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
