import { percent, RarityBadge, tierLabel, tierOf, Tooltip } from "@unlockd/ui";
import type { MouseEvent } from "react";
import type { Achievement } from "../client/types";
import { useI18n } from "../i18n";
import { useShowAchievement, type ShownItem } from "../state/shown";

/** For a button with a badge inside: opens the dialog, and the badge travels into it. */
export function useOpenBadge(items: readonly ShownItem[]) {
  const show = useShowAchievement();
  return (id: number) => (event: MouseEvent<HTMLElement>) => show({ id, items, origin: event.currentTarget.querySelector(".u-rarity") });
}

/** A badge on its own. Its words come up when it is pointed at. */
export function BadgeButton({ achievement, size, hardcore = false, animated = true, play = false, onClick }: {
  achievement: Achievement;
  size: number;
  hardcore?: boolean;
  animated?: boolean;
  play?: boolean;
  onClick: (event: MouseEvent<HTMLElement>) => void;
}) {
  const { t, lang } = useI18n();
  const tier = tierOf(achievement.rarity);
  const words = [
    achievement.title,
    tier && achievement.rarity !== null ? `${tierLabel(tier, lang)}, ${t("profile.share", { share: percent(achievement.rarity, lang) })}` : null,
    hardcore ? t("profile.inHardcore") : null,
  ].filter(Boolean);
  return (
    <Tooltip naming label={words.map((line) => <span key={line} className="tip__line">{line}</span>)}>
      <button type="button" className="badge-button u-press" aria-label={words.join(". ")} onClick={onClick}>
        <RarityBadge
          tier={tier} src={achievement.badge_url} lockedSrc={achievement.badge_locked_url} locked={!achievement.unlocked}
          size={size} animated={animated} play={play}
        />
      </button>
    </Tooltip>
  );
}
