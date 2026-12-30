import type { Shown } from "../state/shown";

export interface AchievementDialogProps {
  shown: Shown | null;
  /** Null closes it. */
  onShow: (shown: Shown | null) => void;
}

/** Everything about one achievement. Nothing is drawn yet. */
export function AchievementDialog(_props: AchievementDialogProps) {
  return null;
}
