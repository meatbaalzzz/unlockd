import { useEffect } from "react";
import type { Art, Pictures } from "../client/types";
import { useApp, useAppState } from "./context";

const NONE: Pictures = { boxart_url: null, title_url: null, screenshot_url: null };

/**
 * What RetroAchievements has of a game that brings no cover of its own. It comes with the game's set,
 * which is asked for if nobody has read it yet: once, because the answer is remembered.
 */
export function usePictures(gameId: number | null | undefined, own?: Art | null): Pictures {
  const { loadRaSet } = useApp();
  const known = useAppState((s) => (gameId ? s.pictures[gameId] : undefined));
  const askable = useAppState((s) => s.account?.web_api === true && s.server !== "offline");
  const wanted = gameId && askable && !known && !own?.capsule ? gameId : null;
  useEffect(() => {
    if (wanted) void loadRaSet(wanted);
  }, [wanted, loadRaSet]);
  return known ?? NONE;
}
