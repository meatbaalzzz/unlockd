import { tauri } from "../client/tauri";
import type { Corner, Settings, Toast } from "../client/types";

/** The window around the page: a layer over the game that exists only while something shows. */
export interface Host {
  listen(on: { settings(settings: Settings): void; toast(toast: Toast): void }): Promise<void>;
  /** From now on the daemon may send. Settings always come before the first toast. */
  ready(): void;
  show(width: number, height: number, position: Corner): Promise<void>;
  hide(): void;
}

export function tauriHost(): Host | null {
  const native = tauri();
  if (!native) return null;
  const { core, event } = native;
  return {
    async listen(on) {
      await event.listen<Settings>("settings", ({ payload }) => on.settings(payload));
      await event.listen<Toast>("toast", ({ payload }) => on.toast(payload));
    },
    ready: () => void core.invoke("overlay_ready"),
    show: (width, height, position) => core.invoke("overlay_show", { width, height, position }),
    hide: () => void core.invoke("overlay_hide"),
  };
}
