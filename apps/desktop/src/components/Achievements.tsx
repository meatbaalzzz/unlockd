import { Badge, BadgeUnlock, SegmentedControl, Icon } from "@unlockd/ui";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Achievement, AchievementSet, RaGame } from "../client/types";
import { useI18n, type I18n } from "../i18n";
import { useShowAchievement } from "../state/shown";

type Filter = "all" | "unlocked" | "locked";
type View = "grid" | "list";
const FILTERS: readonly Filter[] = ["all", "unlocked", "locked"];

let lastView: View = "grid";

function facts(a: Achievement, { t, date }: I18n): string[] {
  return [
    a.unlocked ? (a.unlocked_at ? t("achievement.unlockedOn", { date: date(a.unlocked_at) }) : t("achievement.unlocked")) : t("achievement.locked"),
    ...(a.rarity === null ? [] : [t("achievement.rarity", { n: a.rarity })]),
    ...(a.type ? [t(`achievement.${a.type}`)] : []),
  ];
}

export function Achievements({ set, fresh }: { set: AchievementSet; fresh: number | null }) {
  const { t, number } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>(lastView);
  const count = { all: set.achievements.length, unlocked: set.unlocked, locked: set.achievements.length - set.unlocked };
  // What you have comes first, so the colour grows from the top.
  const sorted = useMemo(
    () => [...set.achievements.filter((a) => a.unlocked), ...set.achievements.filter((a) => !a.unlocked)],
    [set],
  );
  const shown = sorted.filter((a) => filter === "all" || a.unlocked === (filter === "unlocked"));

  return (
    <>
      <div className="set__tools">
        <SegmentedControl
          size="sm"
          label={t("game.filter")}
          value={filter}
          onValueChange={setFilter}
          options={FILTERS.map((value) => ({ value, label: `${t(`game.filter.${value}`)} ${number(count[value])}` }))}
        />
        <SegmentedControl
          size="sm"
          label={t("game.view")}
          iconsOnly
          value={view}
          onValueChange={(next) => {
            lastView = next;
            setView(next);
          }}
          options={[
            { value: "grid", label: t("game.view.grid"), icon: <Icon name="grid" size={16} /> },
            { value: "list", label: t("game.view.list"), icon: <Icon name="list" size={16} /> },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className="set__none muted" role="status">{filter === "all" ? "" : t(`game.filter.none.${filter}`)}</p>
      ) : view === "grid" ? (
        <Grid achievements={shown} ra={set.ra} fresh={fresh} />
      ) : (
        <List achievements={shown} fresh={fresh} />
      )}
    </>
  );
}

function Art({ a, size, fresh }: { a: Achievement; size: number; fresh: boolean }) {
  return fresh
    ? <BadgeUnlock src={a.badge_url} lockedSrc={a.badge_locked_url} size={size} play />
    : <Badge src={a.badge_url} lockedSrc={a.badge_locked_url} locked={!a.unlocked} size={size} />;
}

/** The wall of badges. One stop for Tab; the arrows walk over it. The panel tells you what you are on. */
function Grid({ achievements, ra, fresh }: { achievements: Achievement[]; ra: RaGame; fresh: number | null }) {
  const i18n = useI18n();
  const { t } = i18n;
  const show = useShowAchievement();
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const index = Math.max(0, achievements.findIndex((a) => a.id === at));
  const current = achievements[index]!;

  const open = (id: number, badge: Element | null | undefined) =>
    show({ id, items: achievements.map((achievement) => ({ achievement, ra })), origin: badge ?? null });

  const move = (event: KeyboardEvent) => {
    if (event.key === "Enter") return open(current.id, list.current?.children[index]?.firstElementChild);
    const cells = [...(list.current?.children ?? [])] as HTMLElement[];
    const top = cells[0]?.offsetTop;
    const columns = Math.max(1, cells.findIndex((c) => c.offsetTop !== top) === -1 ? cells.length : cells.findIndex((c) => c.offsetTop !== top));
    const steps: Record<string, number> = {
      ArrowRight: index + 1, ArrowLeft: index - 1, ArrowDown: index + columns, ArrowUp: index - columns, Home: 0, End: cells.length - 1,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = achievements[Math.min(cells.length - 1, Math.max(0, next))];
    if (!target) return;
    setAt(target.id);
    cells[achievements.indexOf(target)]?.focus();
  };

  return (
    <div className="wall">
      <div ref={list} className="wall__badges" role="listbox" aria-label={t("game.achievements")} aria-orientation="horizontal" onKeyDown={move}>
        {achievements.map((a, i) => (
          <div
            key={a.id}
            role="option"
            aria-selected={i === index}
            aria-label={[a.title, a.description.replace(/\.$/, ""), t("points", { n: a.points }), ...facts(a, i18n)].join(". ")}
            tabIndex={i === index ? 0 : -1}
            className="wall__badge"
            onFocus={() => setAt(a.id)}
            onPointerEnter={() => setAt(a.id)}
            onClick={(event) => {
              event.currentTarget.focus();
              open(a.id, event.currentTarget.firstElementChild);
            }}
          >
            <Art a={a} size={64} fresh={fresh === a.id} />
          </div>
        ))}
      </div>
      <aside className="wall__detail" aria-hidden="true">
        <Badge src={current.badge_url} lockedSrc={current.badge_locked_url} locked={!current.unlocked} size={96} loading="eager" />
        <h3>{current.title}</h3>
        <p>{current.description}</p>
        <p className="wall__points"><span className="u-count">{current.points}</span> {t("points.unit", { n: current.points })}</p>
        <ul className="facts">{facts(current, i18n).map((fact) => <li key={fact}>{fact}</li>)}</ul>
      </aside>
    </div>
  );
}

function List({ achievements, fresh }: { achievements: Achievement[]; fresh: number | null }) {
  const i18n = useI18n();
  return (
    <ul className="rows">
      {achievements.map((a) => (
        <li key={a.id} className="rows__row" data-locked={a.unlocked ? undefined : ""}>
          <Art a={a} size={56} fresh={fresh === a.id} />
          <div className="rows__text">
            <h3>{a.title}</h3>
            <p>{a.description}</p>
            <ul className="facts">{facts(a, i18n).map((fact) => <li key={fact}>{fact}</li>)}</ul>
          </div>
          <p className="rows__points">
            <span className="u-count">{a.points}</span> <span>{i18n.t("points.unit", { n: a.points })}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
