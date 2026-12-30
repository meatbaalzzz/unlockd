import { Badge, TierLabel, tierOf } from "@unlockd/ui";
import { memo, useMemo } from "react";
import type { ProfileUnlock, Unlocks } from "../../client/types";
import { BadgeButton, useOpenBadge } from "../../components/BadgeButton";
import { ErrorNotice } from "../../components/Notice";
import { useI18n } from "../../i18n";
import type { Loaded } from "../../state/app";
import { useApp } from "../../state/context";
import { byDay, type Day, type DayGame } from "../../state/profile";
import type { ShownItem } from "../../state/shown";
import type { OpenPlayed } from "../Profile";
import { useDates } from "./dates";
import { Sentinel } from "./Sentinel";

/** Every unlock by day, older ones as you go down. */
export function Timeline({ loaded, onOpen }: { loaded: Loaded<Unlocks>; onOpen: OpenPlayed }) {
  const { t, date } = useI18n();
  const app = useApp();
  const unlocks = loaded.value?.unlocks;
  const days = useMemo(() => byDay(unlocks ?? []), [unlocks]);
  // What the arrows of the dialog walk: each one once, in the order on screen.
  const items = useMemo(() => {
    const once = new Map<number, ShownItem>();
    for (const { games } of days) {
      for (const { ra, unlocks } of games) {
        for (const { achievement } of unlocks) if (!once.has(achievement.id)) once.set(achievement.id, { achievement, ra });
      }
    }
    return [...once.values()];
  }, [days]);
  if (!loaded.value) return null;
  const { next } = loaded.value;
  const first = unlocks?.at(-1);
  return (
    <div className="timeline">
      {days.map((day) => <DayRow key={day.at} day={day} items={items} onOpen={onOpen} />)}
      {loaded.state === "error" ? (
        <ErrorNotice error={loaded.error} title={t("profile.timeline.error")} onRetry={() => void app.loadUnlocks(true).then(app.moreUnlocks)} />
      ) : next !== null ? (
        <Sentinel key={next} busy={loaded.state === "loading"} onReach={() => void app.moreUnlocks()} label={t("profile.older")} />
      ) : (
        <p className="timeline__end muted">{first ? t("profile.timeline.start", { date: date(first.at) }) : t("profile.timeline.none")}</p>
      )}
    </div>
  );
}

const DayRow = memo(function DayRow({ day, items, onOpen }: { day: Day; items: readonly ShownItem[]; onOpen: OpenPlayed }) {
  const { t } = useI18n();
  const dates = useDates();
  return (
    <section className="day" aria-label={dates.day(day.at)}>
      <div className="day__when">
        <h3>{dates.day(day.at)}</h3>
        <p className="muted">{t("profile.timeline.count", { n: day.count })}</p>
      </div>
      <div className="day__games">{day.games.map((game) => <DayGroup key={game.ra.game_id} at={day.at} game={game} items={items} onOpen={onOpen} />)}</div>
    </section>
  );
});

function DayGroup({ at, game, items, onOpen }: { at: number; game: DayGame; items: readonly ShownItem[]; onOpen: OpenPlayed }) {
  const { lang } = useI18n();
  const open = useOpenBadge(items);
  const { ra, console, unlocks } = game;
  const spot = `day:${at}:${ra.game_id}`;
  // The one that deserves words, if there is one.
  const best = unlocks.reduce<ProfileUnlock | null>(
    (best, u) => (u.achievement.rarity !== null && u.achievement.rarity < (best?.achievement.rarity ?? 20) ? u : best), null,
  );
  return (
    <div className="day__game">
      <button type="button" className="day__name" data-opens={spot} onClick={(event) => onOpen(ra, event.currentTarget.querySelector(".u-badge"))}>
        <Badge src={ra.icon_url} size={24} data-cover={spot} />
        <strong>{ra.title}</strong>
        <span className="muted">{console}</span>
      </button>
      <div className="day__badges">
        {unlocks.map(({ achievement, hardcore }) => (
          <BadgeButton key={achievement.id} achievement={achievement} hardcore={hardcore} size={64} onClick={open(achievement.id)} />
        ))}
      </div>
      {best ? <p className="day__best"><strong>{best.achievement.title}</strong> <TierLabel tier={tierOf(best.achievement.rarity)} lang={lang} rarity={best.achievement.rarity} /></p> : null}
    </div>
  );
}
