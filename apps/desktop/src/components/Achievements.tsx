import { Icon, RarityBadge, Reveal, SegmentedControl, TierLabel, tierOf, Tooltip } from "@unlockd/ui";
import { memo, useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Achievement, AchievementSet } from "../client/types";
import { useI18n, type I18n } from "../i18n";
import { share } from "../i18n/share";
import { useFade, useKept } from "../nav";
import { arrange, FILTERS, ORDERS, tally, type Filter, type Order } from "../state/set";
import { useShowAchievement } from "../state/shown";
import { Select } from "./Select";

type View = "grid" | "list";

let lastView: View = "grid";

function facts(a: Achievement, { t, date }: I18n): string[] {
  return [
    a.unlocked ? (a.unlocked_at ? t("achievement.unlockedOn", { date: date(a.unlocked_at) }) : t("achievement.unlocked")) : t("achievement.locked"),
    ...(a.type ? [t(`achievement.${a.type}`)] : []),
  ];
}

/** Opens one, with the rest of its list behind the arrows. */
export type Open = (id: number, badge: Element | null) => void;

export function useOpen(achievements: readonly Achievement[], ra: AchievementSet["ra"]): Open {
  const show = useShowAchievement();
  const list = useRef(achievements);
  list.current = achievements;
  return useCallback(
    (id, badge) => show({ id, items: list.current.map((achievement) => ({ achievement, ra })), origin: badge }),
    [show, ra],
  );
}

export function Achievements({ set, live }: { set: AchievementSet; live: readonly number[] }) {
  const { t, number } = useI18n();
  const [filter, setFilter] = useKept<Filter>("set.filter", "all");
  const [order, setOrder] = useKept<Order>("set.order", "mine");
  const [view, setView] = useState<View>(lastView);
  // Choosing another arrangement puts everything in its place, also what has just been unlocked.
  const [settled, setSettled] = useState<readonly number[]>([]);
  const moving = useMemo(() => live.filter((id) => !settled.includes(id)), [live, settled]);
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    setSettled(live);
    set(value);
  };
  const shown = useMemo(() => arrange(set.achievements, filter, order, moving), [set, filter, order, moving]);
  const open = useOpen(shown, set.ra);
  const count = { all: set.achievements.length, unlocked: set.unlocked, locked: set.achievements.length - set.unlocked };
  const faded = useFade<HTMLDivElement>(`${filter}.${order}.${view}`);

  return (
    <>
      <div className="set__tools">
        <SegmentedControl
          size="sm"
          label={t("game.filter")}
          value={filter}
          onValueChange={change(setFilter)}
          options={FILTERS.map((value) => ({ value, label: `${t(`game.filter.${value}`)} ${number(count[value])}` }))}
        />
        <Select
          label={t("achievement.order")}
          value={order}
          onValueChange={change((value: string) => setOrder(value as Order))}
          options={ORDERS.map((value) => ({ value, label: t(`achievement.order.${value}`) }))}
        />
        <SegmentedControl
          size="sm"
          label={t("game.view")}
          iconsOnly
          value={view}
          onValueChange={change((next: View) => {
            lastView = next;
            setView(next);
          })}
          options={[
            { value: "grid", label: t("game.view.grid"), icon: <Icon name="grid" size={16} /> },
            { value: "list", label: t("game.view.list"), icon: <Icon name="list" size={16} /> },
          ]}
        />
      </div>
      <div ref={faded}>
        {shown.length === 0 ? (
          <p className="set__none muted" role="status">{filter === "all" ? "" : t(`game.filter.none.${filter}`)}</p>
        ) : view === "grid" ? (
          <Wall achievements={shown} name={`set.${set.ra.game_id}`} live={moving} onOpen={open} />
        ) : (
          <ul className="rows">{shown.map((a) => <Row key={a.id} a={a} live={moving.includes(a.id)} onOpen={open} />)}</ul>
        )}
      </div>
    </>
  );
}

/** How many you have of each tier. */
export function Tally({ achievements }: { achievements: readonly Achievement[] }) {
  const { t, lang } = useI18n();
  const tiers = tally(achievements);
  if (tiers.length === 0) return null;
  return (
    <ul className="tally" aria-label={t("achievement.tally")}>
      {tiers.map(({ tier, unlocked, total }) => (
        <li key={tier} data-none={unlocked === 0 ? "" : undefined}>
          <TierLabel tier={tier} lang={lang} />{" "}
          <span className="u-count" aria-hidden="true">{unlocked}/{total}</span>
          <span className="u-visually-hidden">{t("achievement.tally.of", { unlocked, total })}</span>
        </li>
      ))}
    </ul>
  );
}

export function Art({ a, live, size, animated = true }: { a: Achievement; live: boolean; size: number; animated?: boolean }) {
  return (
    <RarityBadge
      // Another badge, so that it starts locked and closes its frame at the end.
      key={live ? "live" : "still"}
      tier={tierOf(a.rarity)}
      size={size}
      src={a.badge_url}
      lockedSrc={a.badge_locked_url}
      locked={!a.unlocked}
      play={live && a.unlocked}
      animated={animated}
    />
  );
}

/** The wall of badges. One stop for Tab; the arrows walk over it, Enter opens. */
function Wall({ achievements, name, live, onOpen }: { achievements: Achievement[]; name: string; live: readonly number[]; onOpen: Open }) {
  const { t } = useI18n();
  const [at, setAt] = useState<number | null>(null);
  const index = Math.max(0, achievements.findIndex((a) => a.id === at));

  const move = (event: KeyboardEvent<HTMLElement>) => {
    // Not the children: the tooltip of the badge you are on is one of them.
    const cells = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      return onOpen(achievements[index]!.id, cells[index]!.firstElementChild);
    }
    const top = cells[0]?.offsetTop;
    const second = cells.findIndex((c) => c.offsetTop !== top);
    const columns = second === -1 ? cells.length : second;
    const steps: Record<string, number> = {
      ArrowRight: index + 1, ArrowLeft: index - 1, ArrowDown: index + columns, ArrowUp: index - columns, Home: 0, End: cells.length - 1,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    cells[Math.min(cells.length - 1, Math.max(0, next))]?.focus();
  };

  return (
    <Reveal
      name={name}
      className="wall"
      role="listbox"
      aria-label={t("game.achievements")}
      aria-orientation="horizontal"
      onKeyDown={move}
    >
      {achievements.map((a, i) => <Cell key={a.id} a={a} current={i === index} live={live.includes(a.id)} onAt={setAt} onOpen={onOpen} />)}
    </Reveal>
  );
}

/** Two hundred of them, so each one is drawn again only when it changes. */
const Cell = memo(function Cell({ a, current, live, onAt, onOpen }: {
  a: Achievement;
  current: boolean;
  live: boolean;
  onAt: (id: number) => void;
  onOpen: Open;
}) {
  const i18n = useI18n();
  const { t, lang } = i18n;
  const who = a.rarity === null ? [] : [t("achievement.rarity", { share: share(a.rarity, lang) })];
  return (
    <Tooltip naming label={<><strong>{a.title}</strong><span>{a.description}</span></>}>
      <div
        role="option"
        aria-selected={current}
        aria-label={[a.title, a.description.replace(/\.$/, ""), t("points", { n: a.points }), ...facts(a, i18n), ...who].join(". ")}
        tabIndex={current ? 0 : -1}
        className="wall__badge u-press"
        data-achievement={a.id}
        onFocus={() => onAt(a.id)}
        onClick={(event) => {
          event.currentTarget.focus();
          onOpen(a.id, event.currentTarget.firstElementChild);
        }}
      >
        <Art a={a} size={64} live={live} />
      </div>
    </Tooltip>
  );
});

const Row = memo(function Row({ a, live, onOpen }: { a: Achievement; live: boolean; onOpen: Open }) {
  const i18n = useI18n();
  const { t, lang } = i18n;
  return (
    <li className="rows__row" data-achievement={a.id} data-locked={a.unlocked ? undefined : ""}>
      <Art a={a} size={64} live={live} animated={false} />
      <div className="rows__text">
        <h3>
          <button type="button" onClick={(event) => onOpen(a.id, event.currentTarget.closest("li")!.firstElementChild)}>{a.title}</button>
        </h3>
        <p>{a.description}</p>
        <ul className="facts">{facts(a, i18n).map((fact) => <li key={fact}>{fact}</li>)}</ul>
      </div>
      <TierLabel tier={tierOf(a.rarity)} lang={lang} rarity={a.rarity} />
      <p className="rows__points"><span className="u-count">{a.points}</span> <span>{t("points.unit", { n: a.points })}</span></p>
    </li>
  );
});
