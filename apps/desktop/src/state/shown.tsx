import { createContext, useContext } from "react";
import type { Achievement, RaGame } from "../client/types";

export interface ShownItem {
  achievement: Achievement;
  ra: RaGame;
}

/** The achievement whose dialog is open. */
export interface Shown {
  /** Which of `items`. */
  id: number;
  /** What the arrows walk, in the order on screen. The state may know newer versions of them. */
  items: readonly ShownItem[];
  /** The badge that was pressed. It travels into the dialog and back. */
  origin: Element | null;
}

const Context = createContext<(shown: Shown | null) => void>(() => {});
export const ShowProvider = Context.Provider;

/** Opens the achievement dialog from anywhere. Null closes it; so does going to another page. */
export const useShowAchievement = () => useContext(Context);
