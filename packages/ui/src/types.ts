/** The parts of docs/IPC.md this package renders. Structurally identical to the daemon's types. */
export type Corner =
  | "top-left" | "top-center" | "top-right"
  | "bottom-left" | "bottom-center" | "bottom-right";

export type ToastTheme = "unlockd" | "trophy" | "super16" | "dmg" | "cart64" | "arcade";

export type ToastKind = "achievement" | "mastery" | "connected";

export interface Toast {
  kind: ToastKind;
  title: string;
  description: string;
  points: number | null;
  badge_url: string | null;
  game: string | null;
}

/** An achievement that can be earned right now, until it is failed or earned. */
export interface Challenge {
  id: number;
  title: string;
  description: string;
  badge_url: string;
}

/** How much of a challenge is on screen. */
export type ChallengeDetail = "badge" | "title" | "full";

export const CHALLENGE_DETAILS: readonly ChallengeDetail[] = ["badge", "title", "full"];

export type Lang = "en" | "es";

export const CORNERS: readonly Corner[] = [
  "top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right",
];

export const TOAST_THEMES: readonly ToastTheme[] = [
  "unlockd", "trophy", "super16", "dmg", "cart64", "arcade",
];
