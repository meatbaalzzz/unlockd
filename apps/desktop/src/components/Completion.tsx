import { CompletionCelebration } from "@unlockd/ui";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Cover } from "../art/Cover";
import type { AchievementSet } from "../client/types";
import { useI18n } from "../i18n";
import { useLive } from "../state/live";

/** The last badge fills and closes its frame first. */
const AFTER = 1300;

/** The celebration of a set, once, when its last achievement unlocks in front of you. */
export function Completion({ name, cover, boxart, set }: { name: string; cover: string | null; boxart: string | null; set: AchievementSet }) {
  const { t } = useI18n();
  const live = useLive();
  // Where it plays, chosen once: moving it would start it again.
  const [stage, setStage] = useState<Element | "before" | "over">("before");
  const total = set.achievements.length;
  const earned = total > 0 && set.unlocked === total && set.achievements.some((a) => live.includes(a.id));
  useEffect(() => {
    if (!earned) return;
    // An open dialog is above the whole page.
    const timer = setTimeout(() => setStage((now) => (now === "before" ? document.querySelector("dialog[open]") ?? document.body : now)), AFTER);
    return () => clearTimeout(timer);
  }, [earned]);
  if (typeof stage === "string") return null;
  return createPortal(
    <CompletionCelebration
      viewport
      art={<Cover name={name} src={cover} boxart={boxart} />}
      title={t("game.completed")}
      detail={name}
      count={total}
      badges={set.achievements.slice(0, 16).map((a) => a.badge_url)}
      onDone={() => setStage("over")}
    />,
    stage,
  );
}
