import { Button, Icon, Led, Progress, SegmentedControl, TextField } from "@unlockd/ui";
import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import { Cover } from "../art/Cover";
import type { Game } from "../client/types";
import { Notice } from "../components/Notice";
import { useI18n } from "../i18n";
import { useFade, useKept, useNav } from "../nav";
import type { Progress as Known } from "../state/app";
import { useApp, useAppState } from "../state/context";
import { matchesFilter, needOf, searchGames, shelfOrder, type LibraryFilter } from "../state/need";
import { LiveStrip } from "./LiveStrip";

export interface LibraryProps {
  onAdd: () => void;
  onQuiver: () => void;
  onAccount: () => void;
}

const FILTERS: readonly LibraryFilter[] = ["all", "ready", "attention"];

export function Library({ onAdd, onQuiver, onAccount }: LibraryProps) {
  const { t, error: explain } = useI18n();
  const app = useApp();
  const { games, progress, sessions, account, server, warnings, failed, ready } = useAppState((s) => ({
    games: s.games, progress: s.progress, sessions: s.sessions, account: s.account, server: s.server, warnings: s.warnings,
    failed: s.failed, ready: s.ready,
  }));
  const nav = useNav();
  const onOpen = useCallback((game: Game, cover: Element | null) => nav.go({ page: "game", id: game.id }, cover), [nav]);
  const [query, setQuery] = useKept("query", "");
  const [filter, setFilter] = useKept<LibraryFilter>("filter", "all");
  const results = useFade<HTMLDivElement>(filter);
  const search = useRef<HTMLInputElement>(null);
  const wanted = useDeferredValue(query);
  const shelf = useMemo(() => shelfOrder(games ?? []), [games]);
  const shown = useMemo(
    () => searchGames(shelf, wanted).filter((game) => matchesFilter(needOf(game, progress), filter)),
    [shelf, wanted, filter, progress],
  );

  if (failed && !games) {
    return (
      <div className="down" role="alert">
        <Led state="offline" />
        <h1 tabIndex={-1}>{t("load.failed")}</h1>
        <p>{explain(failed)}</p>
        <Button variant="primary" onClick={() => void app.load()}>{t("common.retry")}</Button>
      </div>
    );
  }

  if (ready && shelf.length === 0) return <EmptyShelf onAdd={onAdd} onQuiver={onQuiver} />;

  return (
    <div className="library">
      {sessions.map((session) => <LiveStrip key={session.id} session={session} onOpen={onOpen} onAccount={onAccount} />)}

      <header className="library__head">
        <h1 tabIndex={-1} data-glide="">
          {t("library.title")}
          {games ? <span className="library__count u-count" aria-label={t("library.count", { n: shelf.length })}>{shelf.length}</span> : null}
        </h1>
        <div className="library__tools" data-glide="">
          <SegmentedControl
            label={t("library.filter")}
            value={filter}
            onValueChange={setFilter}
            options={FILTERS.map((value) => ({ value, label: t(`library.filter.${value}`) }))}
          />
          <TextField
            ref={search}
            data-search=""
            type="search"
            className="library__search"
            label={t("library.search")}
            hideLabel
            placeholder={t("library.search")}
            value={query}
            spellCheck={false}
            prefix={<Icon name="search" size={18} />}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
          />
          <Button icon={<Icon name="plus" size={18} />} onClick={onAdd}>{t("library.add")}</Button>
        </div>
      </header>

      {warnings.length > 0 ? <Warnings warnings={warnings} /> : null}
      {ready && !account ? (
        <Notice tone="attention" actions={<Button variant="primary" size="sm" onClick={onAccount}>{t("library.connect")}</Button>}>
          <p>{t("library.loggedOut")}</p>
        </Notice>
      ) : null}
      {account && server === "offline" ? <Notice tone="attention" live><p>{t("library.offline")}</p></Notice> : null}

      <div ref={results}>
        {!games ? (
          <Skeleton label={t("common.loading")} />
        ) : shown.length > 0 ? (
          <ul className="shelf">
            {shown.map((game) => (
              <GameCard key={game.id} game={game} known={game.ra ? progress[game.ra.game_id] : undefined} onOpen={onOpen} />
            ))}
          </ul>
        ) : (
          <div className="blank" role="status">
            <h2>{t("library.none.title")}</h2>
            <p>{wanted.trim() ? t("library.none.search", { query: wanted.trim() }) : filter === "all" ? "" : t(`library.none.${filter}`)}</p>
            <Button
              onClick={() => {
                setQuery("");
                setFilter("all");
                search.current?.focus();
              }}
            >
              {t("library.none.clear")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The cover is the one that travels into the page. */
export type OpenGame = (game: Game, cover: Element | null) => void;

const GameCard = memo(function GameCard({ game, known, onOpen }: { game: Game; known: Known | undefined; onOpen: OpenGame }) {
  const { t } = useI18n();
  const cover = useRef<HTMLButtonElement>(null);
  const need = needOf(game, game.ra && known ? { [game.ra.game_id]: known } : {});
  return (
    <li className="card" data-need={need.kind} data-glide="">
      <button
        ref={cover}
        type="button"
        className="card__button"
        data-opens={`shelf:${game.id}`}
        onClick={() => onOpen(game, cover.current?.querySelector(".cover") ?? null)}
      >
        <Cover name={game.name} src={game.art.capsule} spot={`shelf:${game.id}`} />
        <span className="card__name">{game.name}</span>
        {need.kind === "progress" ? (
          <span className="card__progress" data-full={need.progress.unlocked === need.progress.total ? "" : undefined}>
            <span className="u-visually-hidden">{t("need.progress", { unlocked: need.progress.unlocked, total: need.progress.total })}</span>
            <span className="u-count" aria-hidden="true">{need.progress.unlocked}/{need.progress.total}</span>
            <span className="card__bar" aria-hidden="true"><Progress label="" value={need.progress.unlocked} max={need.progress.total} mastery /></span>
          </span>
        ) : (
          <span className="card__need" data-fixable={need.kind === "needs" && need.fixable ? "" : undefined}>
            {need.kind === "needs" ? t(need.key, need.vars) : need.kind === "live" ? t("need.live") : t("need.ready")}
          </span>
        )}
      </button>
    </li>
  );
});

function Warnings({ warnings }: { warnings: readonly string[] }) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <Notice
      tone="attention"
      title={t("library.warnings", { n: warnings.length })}
      actions={<Button size="sm" variant="quiet" onClick={() => setHidden(true)}>{t("common.dismiss")}</Button>}
    >
      <ul className="notice__list" lang="en">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
    </Notice>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="u-visually-hidden">{label}</span>
      <ul className="shelf" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <li key={i} className="card card--ghost"><span className="cover" /><span className="card__line" /></li>
        ))}
      </ul>
    </div>
  );
}

const GHOSTS = ["Lantern", "Orchard", "Harbor", "Comet", "Velvet"];

function EmptyShelf({ onAdd, onQuiver }: { onAdd: () => void; onQuiver: () => void }) {
  const { t } = useI18n();
  return (
    <div className="empty">
      <div className="empty__shelf" aria-hidden="true">{GHOSTS.map((name) => <span key={name} className="cover" />)}</div>
      <h1 tabIndex={-1}>{t("library.empty.title")}</h1>
      <p>{t("library.empty.body")}</p>
      <div className="form__actions">
        <Button variant="primary" size="lg" onClick={onQuiver}>{t("library.empty.quiver")}</Button>
        <Button size="lg" onClick={onAdd}>{t("library.empty.manual")}</Button>
      </div>
    </div>
  );
}
