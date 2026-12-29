import type { Listener, Transport } from "./client";
import type { Connection, DaemonEvent } from "./types";

/** The part of Tauri's global this app uses. What it may do is listed in src-tauri/capabilities. */
export interface TauriGlobal {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
  event: { listen<T>(name: string, handler: (event: { payload: T }) => void): Promise<() => void> };
}

export function tauri(): TauriGlobal | null {
  return (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}

export function tauriTransport({ core, event }: TauriGlobal): Transport {
  return {
    async connect(listener: Listener) {
      await event.listen<DaemonEvent>("daemon", ({ payload }) => listener.event(payload));
      await event.listen<Connection>("connection", ({ payload }) => listener.connection(payload));
      return core.invoke<Connection>("connect");
    },
    call: (method, params) => core.invoke("rpc", { method, params }),
    retry: () => core.invoke("retry"),
    pick: (kind, title) => core.invoke("pick", { kind, title }),
    openLink: (url) => core.invoke("open_link", { url }),
    copy: (text) => core.invoke("copy_text", { text }),
  };
}
