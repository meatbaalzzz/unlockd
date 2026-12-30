import { CompletedFrame, CountUp, Icon, Progress } from "@unlockd/ui";
import type { ReactNode } from "react";
import { Cover, Hero } from "../art/Cover";
import type { AchievementSet, Art } from "../client/types";
import { useI18n } from "../i18n";
import { useNav } from "../nav";
import { placeOf } from "../routes";
import { useAppState } from "../state/context";
import { usePictures } from "../state/pictures";
import { useStore } from "../state/store";
import { Completion } from "./Completion";

/** The top of a game's page: its picture, its cover, how far you are. The same for games that are not on the shelf. */
export function GameHead({ name, gameId, art, facts, set, waiting = false, children }: {
  name: string;
  /** Its id on RetroAchievements. */
  gameId: number | null;
  art: Art | null;
  facts: readonly (string | null | undefined)[];
  set: AchievementSet | null;
  /** The set is on its way: keeps its place, so that nothing jumps when it comes. */
  waiting?: boolean;
  /** What can be done with it. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const pictures = usePictures(gameId, art);
  const total = set?.achievements.length ?? 0;
  const complete = set !== null && total > 0 && set.unlocked === total;
  const known = facts.filter(Boolean);
  return (
    <header className="game__top">
      <Hero className="game__hero" name={name} src={art?.hero ?? null} pictures={pictures} />
      <Back />
      <div className="game__head" data-glide="">
        <div className="game__cover">
          <CompletedFrame complete={complete}><Cover name={name} src={art?.capsule ?? null} boxart={pictures.boxart_url} spot="page" /></CompletedFrame>
        </div>
        <div className="game__intro">
          <h1 tabIndex={-1}>{name}</h1>
          {known.length > 0 ? <ul className="facts">{known.map((fact) => <li key={fact}>{fact}</li>)}</ul> : null}
          {set && total > 0 ? (
            <div className="game__score">
              <span className="game__fraction u-count" aria-hidden="true"><CountUp value={set.unlocked} />/{total}</span>
              <div className="game__meter">
                <Progress label={t("game.achievements")} value={set.unlocked} max={total} valueText={t("need.progress", { unlocked: set.unlocked, total })} mastery />
                <p>
                  {t("game.earned", { earned: set.earned_points, total: set.total_points })}
                  {complete ? <strong className="gold">{t("game.completed")}</strong> : null}
                </p>
              </div>
            </div>
          ) : waiting && !set ? (
            <div className="game__score game__score--ghost" aria-hidden="true">
              <span className="game__fraction u-count">0/0</span>
              <div className="game__meter"><Progress label="" value={0} max={1} /><p>&nbsp;</p></div>
            </div>
          ) : null}
          {children}
        </div>
      </div>
      {set ? <Completion key={set.ra.game_id} name={name} cover={art?.capsule ?? null} boxart={pictures.boxart_url} set={set} /> : null}
    </header>
  );
}

/** To the page you came from. Its name is there for those who do not see where they are. */
function Back() {
  const { t } = useI18n();
  const nav = useNav();
  const before = useStore(nav.history.store, (s) => s.entries.at(-2)?.route ?? null);
  const game = useAppState((s) => (before?.page === "game" ? s.games?.find((g) => g.id === before.id)?.name : undefined));
  if (!before) return null;
  const place = placeOf(before);
  const name = place ? t(`nav.${place}`) : before.page === "ra" ? before.title : game ?? t("common.back");
  return (
    <button type="button" className="game__back" data-glide="" aria-label={t("nav.back", { page: name })} onClick={nav.back}>
      <Icon name="chevron-left" size={16} />
      {t("common.back")}
    </button>
  );
}
