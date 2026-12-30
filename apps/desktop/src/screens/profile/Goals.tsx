import { Button, Progress, RarityBadge, TierLabel, tierOf } from "@unlockd/ui";
import { useEffect, useMemo } from "react";
import { Cover } from "../../art/Cover";
import type { Week } from "../../client/types";
import { BadgeButton, useOpenBadge } from "../../components/BadgeButton";
import { useI18n } from "../../i18n";
import { missing, type Goal } from "../../state/profile";
import { useApp, useAppState } from "../../state/context";
import { usePictures } from "../../state/pictures";
import type { OpenPlayed } from "../Profile";

/** The next step: the set you are closest to finishing with what is left of it, and a few more. */
export function Goals({ goals, onOpen }: { goals: readonly Goal[]; onOpen: OpenPlayed }) {
  const { t } = useI18n();
  const [first, ...rest] = goals;
  if (!first) return null;
  return (
    <section className="goals" aria-labelledby="goals-title" data-glide="">
      <h2 id="goals-title">{t(first.unlocked > 0 ? "profile.goals" : "profile.goals.first")}</h2>
      <Lead key={first.ra.game_id} goal={first} onOpen={onOpen} />
      {rest.length > 0 ? (
        <ul className="goals__rest">
          {rest.map((goal) => <li key={goal.ra.game_id}><Other goal={goal} onOpen={onOpen} /></li>)}
        </ul>
      ) : null}
    </section>
  );
}

function Other({ goal: { ra, own, total, unlocked }, onOpen }: { goal: Goal; onOpen: OpenPlayed }) {
  const { t } = useI18n();
  const pictures = usePictures(ra.game_id, own?.art);
  const spot = `goal:${ra.game_id}`;
  const name = own?.name ?? ra.title;
  return (
    <button
      type="button" className="goal u-press" data-opens={spot}
      onClick={(event) => onOpen(ra, event.currentTarget.querySelector(".cover"))}
    >
      <Cover name={name} src={own?.art.capsule ?? null} boxart={pictures.boxart_url} spot={spot} />
      <span className="goal__text">
        <span className="goal__name">{name}</span>
        <span className="goal__left">{t("profile.left", { n: total - unlocked })}</span>
        <Progress label={t("game.achievements")} value={unlocked} max={total} valueText={t("need.progress", { unlocked, total })} />
      </span>
    </button>
  );
}

/** The same shape, before anybody knows what goes in it. */
export function GoalsGhost() {
  const { t } = useI18n();
  return (
    <div className="goals goals--ghost" role="status">
      <h2>{t("profile.goals")}</h2>
      <span className="u-visually-hidden">{t("common.loading")}</span>
      <div className="lead" aria-hidden="true"><span className="cover" /><div className="lead__text"><i /><i /><i /></div></div>
      <div className="goals__rest" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="goal"><span className="cover" /><i /></div>)}</div>
    </div>
  );
}

/** How many of the missing ones are shown next to the one to go for. */
const MORE = 5;

function Lead({ goal, onOpen }: { goal: Goal; onOpen: OpenPlayed }) {
  const { t, lang } = useI18n();
  const { loadSet, loadRaSet } = useApp();
  const { ra, own, total, unlocked } = goal;
  const loaded = useAppState((s) => (own ? s.sets[own.id] : undefined) ?? s.raSets[ra.game_id]);
  const known = loaded?.value ?? null;
  const ownId = own?.id;
  const pictures = usePictures(ra.game_id, own?.art);
  useEffect(() => {
    if (known) return;
    void (ownId ? loadSet(ownId) : loadRaSet(ra.game_id));
    // Once: a failure here is not worth insisting on.
  }, [ownId, ra.game_id, loadSet, loadRaSet]);
  const left = useMemo(() => (known ? missing(known) : []), [known]);
  const items = left.map((achievement) => ({ achievement, ra }));
  const open = useOpenBadge(items);
  const [next, ...others] = left;
  const name = own?.name ?? ra.title;
  const spot = `goal:${ra.game_id}`;
  const enter = () => onOpen(ra, document.querySelector(`.lead [data-cover="${spot}"]`));
  const tier = next ? tierOf(next.rarity) : null;
  return (
    <div className="lead">
      <button type="button" className="lead__cover u-press" data-opens={spot} aria-label={name} onClick={enter}>
        <Cover name={name} src={own?.art.capsule ?? null} boxart={pictures.boxart_url} spot={spot} />
      </button>
      <div className="lead__text">
        <h3>{name}</h3>
        <p className="lead__left">{unlocked > 0 ? t("profile.left", { n: total - unlocked }) : t("profile.untouched", { n: total })}</p>
        <Progress grow label={t("game.achievements")} value={unlocked} max={total} valueText={t("need.progress", { unlocked, total })} />
        {next ? (
          <button type="button" className="lead__next" onClick={open(next.id)}>
            <RarityBadge tier={tier} src={next.badge_url} lockedSrc={next.badge_locked_url} locked size={64} />
            <span>
              <strong>{next.title}</strong>
              <span>{next.description}</span>
              <TierLabel tier={tier} lang={lang} rarity={next.rarity} />
            </span>
          </button>
        ) : loaded?.state === "error" ? null : <span className="lead__next lead__next--ghost" aria-hidden="true"><i /><i /></span>}
        <div className="lead__foot">
          <Button variant="primary" onClick={enter}>{t("profile.go")}</Button>
          {others.length > 0 ? (
            <div className="lead__others" role="group" aria-label={t("profile.others")}>
              {others.slice(0, MORE).map((a) => <BadgeButton key={a.id} achievement={a} size={40} onClick={open(a.id)} />)}
              {others.length > MORE ? <span className="u-count muted">+{others.length - MORE}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** One line about the achievement everybody is after these days. */
export function WeekLine({ week }: { week: Week }) {
  const { t, lang } = useI18n();
  const { achievement, ra } = week;
  const open = useOpenBadge([{ achievement, ra }]);
  const tier = tierOf(achievement.rarity);
  return (
    <button type="button" className="week" onClick={open(achievement.id)} data-glide="">
      <RarityBadge
        tier={tier} src={achievement.badge_url} lockedSrc={achievement.badge_locked_url} locked={!achievement.unlocked} size={48} animated={false}
      />
      <span className="week__text">
        <span className="muted">{t(achievement.unlocked ? "profile.week.done" : "profile.week")}</span>
        <span><strong>{achievement.title}</strong>, {ra.title}</span>
      </span>
      <TierLabel tier={tier} lang={lang} rarity={achievement.rarity} />
    </button>
  );
}
