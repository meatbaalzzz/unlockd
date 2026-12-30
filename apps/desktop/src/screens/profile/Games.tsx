import { Badge, Progress, SegmentedControl } from "@unlockd/ui";
import { memo, useMemo } from "react";
import type { ProfileGame } from "../../client/types";
import { Select } from "../../components/Select";
import { useI18n } from "../../i18n";
import { useFade, useKept } from "../../nav";
import { GAME_ORDERS, orderGames, stageOf, type GameOrder, type Stage } from "../../state/profile";
import type { OpenPlayed } from "../Profile";
import { useDates } from "./dates";
import { Sentinel } from "./Sentinel";

type Filter = "all" | Stage;
const FILTERS: readonly Filter[] = ["all", "playing", "beaten", "completed"];
/** Some accounts have more than a thousand games. Rows are added as you go down. */
const STEP = 40;

export function Games({ games, onOpen }: { games: readonly ProfileGame[]; onOpen: OpenPlayed }) {
  const { t, number } = useI18n();
  const [filter, setFilter] = useKept<Filter>("games.filter", "all");
  const [order, setOrder] = useKept<GameOrder>("games.order", "recent");
  const [length, setLength] = useKept("games.length", STEP);
  const list = useFade<HTMLDivElement>(`${filter} ${order}`);
  const count = useMemo(() => {
    const counts: Record<Filter, number> = { all: games.length, playing: 0, beaten: 0, completed: 0 };
    for (const game of games) counts[stageOf(game)] += 1;
    return counts;
  }, [games]);
  const shown = useMemo(
    () => orderGames(games, order).filter((game) => filter === "all" || stageOf(game) === filter),
    [games, order, filter],
  );
  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLength(STEP);
  };

  return (
    <div className="played">
      <div className="played__tools">
        <SegmentedControl
          size="sm" label={t("game.filter")} value={filter} onValueChange={choose(setFilter)}
          options={FILTERS.map((value) => ({ value, label: `${t(`profile.games.${value}`)} ${number(count[value])}` }))}
        />
        <Select
          label={t("profile.order")} value={order} onValueChange={(value) => choose(setOrder)(value as GameOrder)}
          options={GAME_ORDERS.map((value) => ({ value, label: t(`profile.order.${value}`) }))}
        />
      </div>
      <div ref={list}>
        {shown.length === 0 ? <p className="muted" role="status">{t(filter === "all" ? "profile.games.none" : `profile.games.none.${filter}`)}</p> : null}
        <ul className="played__list">{shown.slice(0, length).map((game) => <Row key={game.ra.game_id} game={game} onOpen={onOpen} />)}</ul>
        {shown.length > length ? <Sentinel key={length} onReach={() => setLength(length + STEP)} label={t("profile.more")} /> : null}
      </div>
    </div>
  );
}

const Row = memo(function Row({ game, onOpen }: { game: ProfileGame; onOpen: OpenPlayed }) {
  const { t } = useI18n();
  const dates = useDates();
  const { ra, console, total, unlocked, award, last_unlock_at } = game;
  const stage = stageOf(game);
  const spot = `played:${ra.game_id}`;
  const left = total - unlocked;
  const words = [
    stage === "playing" ? null : t(award === "mastered" || award === "beaten-hardcore" ? `profile.stage.${stage}.hardcore` : `profile.stage.${stage}`),
    left > 0 ? t("profile.left", { n: left }) : null,
  ].filter(Boolean);
  return (
    <li>
      <button
        type="button" className="played__row" data-stage={stage} data-opens={spot}
        onClick={(event) => onOpen(ra, event.currentTarget.querySelector(".u-badge"))}
      >
        <Badge src={ra.icon_url} size={48} data-cover={spot} />
        <span className="played__name"><strong>{ra.title}</strong><span className="muted">{console.name}</span></span>
        <span className="played__stage">{words.map((word, i) => <span key={word} data-last={i === words.length - 1 ? "" : undefined}>{word}</span>)}</span>
        <span className="played__count u-count" aria-hidden="true">{unlocked}/{total}</span>
        <Progress label={t("game.achievements")} value={unlocked} max={total} valueText={t("need.progress", { unlocked, total })} mastery />
        <span className="played__date muted">{last_unlock_at ? dates.short(last_unlock_at) : null}</span>
      </button>
    </li>
  );
});
