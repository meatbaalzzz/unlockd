import type { ReactNode } from "react";
import type { AchievementSet } from "../client/types";
import { useI18n } from "../i18n";
import type { Loaded } from "../state/app";
import { useLive } from "../state/live";
import { Achievements, Tally } from "./Achievements";
import { ErrorNotice, Notice } from "./Notice";
import { Reach } from "./Reach";

/** The achievements of a game in every state they can be in. */
export function SetSection({ loaded, none, unknown, reach = true, onRetry }: {
  loaded: Loaded<AchievementSet> | null | undefined;
  /** Why there is nothing to ask for, when that is known beforehand. */
  none: { body: string; actions?: ReactNode } | null;
  /** What it means here that RetroAchievements does not know it. */
  unknown: string;
  /** Whether to suggest what to go for. Not where nothing can unlock. */
  reach?: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const live = useLive();
  const nothing = (body: string, actions?: ReactNode) => <Notice title={t("game.none.title")} actions={actions}><p>{body}</p></Notice>;
  const set = loaded?.value;
  const body = () => {
    if (none) return nothing(none.body, none.actions);
    if (set) {
      return (
        <>
          {loaded.state === "error" ? <ErrorNotice error={loaded.error} title={t("game.achievements.stale")} onRetry={onRetry} /> : null}
          {set.achievements.length > 0 ? <Achievements set={set} live={live} /> : nothing(t("game.none.empty"))}
        </>
      );
    }
    if (loaded?.state === "error") {
      if (loaded.error.code === "not_found") return nothing(unknown);
      return <ErrorNotice error={loaded.error} title={t("game.achievements.error")} onRetry={onRetry} />;
    }
    return (
      <div role="status">
        <span className="u-visually-hidden">{t("game.achievements.loading")}</span>
        <div className="wall wall--ghost" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <span key={i} />)}</div>
      </div>
    );
  };
  return (
    <>
      {reach && !none && set ? <Reach set={set} live={live} /> : null}
      <section className="set" aria-labelledby="set-title">
        <div className="set__head">
          <h2 id="set-title">{t("game.achievements")}</h2>
          {!none && set ? <Tally achievements={set.achievements} /> : null}
        </div>
        {body()}
      </section>
    </>
  );
}
