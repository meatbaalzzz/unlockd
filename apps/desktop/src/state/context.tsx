import { createContext, useContext, useState } from "react";
import { ApiError } from "../client/client";
import type { App, AppState } from "./app";
import { useStore } from "./store";

const Context = createContext<App | null>(null);
export const AppProvider = Context.Provider;

export function useApp(): App {
  const app = useContext(Context);
  if (!app) throw new Error("useApp needs an AppProvider");
  return app;
}

export function useAppState<T>(select: (state: AppState) => T): T {
  return useStore(useApp().store, select);
}

export interface Task<A extends unknown[]> {
  busy: boolean;
  error: ApiError | null;
  /** True if it worked. */
  run(...args: A): Promise<boolean>;
  reset(): void;
}

/** One action of the user: running, failed, or neither. */
export function useTask<A extends unknown[]>(work: (...args: A) => Promise<unknown>): Task<A> {
  const [state, setState] = useState<{ busy: boolean; error: ApiError | null }>({ busy: false, error: null });
  return {
    ...state,
    reset: () => setState({ busy: false, error: null }),
    async run(...args) {
      setState({ busy: true, error: null });
      try {
        await work(...args);
        setState({ busy: false, error: null });
        return true;
      } catch (thrown) {
        setState({ busy: false, error: ApiError.from(thrown) });
        return false;
      }
    },
  };
}
