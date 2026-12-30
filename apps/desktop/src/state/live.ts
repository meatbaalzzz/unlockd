import { useRef } from "react";
import { useApp, useAppState } from "./context";

/**
 * The achievements unlocked since this component appeared, oldest first: the ones that deserve
 * their animation. Read from every change of the store, because two unlocks can share a render.
 */
export function useLive(): readonly number[] {
  const app = useApp();
  const seen = useRef({ last: app.store.get().lastUnlock, ids: [] as readonly number[] });
  return useAppState(({ lastUnlock }) => {
    if (lastUnlock !== seen.current.last) {
      seen.current = { last: lastUnlock, ids: lastUnlock ? [...seen.current.ids, lastUnlock.achievement.id] : seen.current.ids };
    }
    return seen.current.ids;
  });
}
