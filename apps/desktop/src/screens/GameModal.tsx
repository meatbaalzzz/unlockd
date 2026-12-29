import { Button, Dialog, Icon, Progress, travel } from "@unlockd/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cover, Hero } from "../art/Cover";
import type { AchievementSet, Game } from "../client/types";
import { Achievements } from "../components/Achievements";
import { External } from "../components/External";
import { ErrorNotice, Notice } from "../components/Notice";
import { Path } from "../components/PathField";
import { SupportNotice } from "../components/SupportNotice";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import type { Loaded } from "../state/app";
import { useApp, useAppState, useTask } from "../state/context";

export interface GameModalProps {
  gameId: string | null;
  /** The cover that was clicked, which travels into the modal. */
  origin: Element | null;
  onClose: () => void;
  onAccount: () => void;
}

export function GameModal({ gameId, origin, onClose, onAccount }: GameModalProps) {
  const { t } = useI18n();
  const found = useAppState((s) => s.games?.find((g) => g.id === gameId) ?? null);
  // Keeps drawing the game while the modal closes, and after it has been unlinked.
  const last = useRef<Game | null>(null);
  if (found) last.current = found;
  const game = found ?? last.current;
  const [asking, setAsking] = useState(false);
  const app = useApp();
  const unlink = useTask(async (id: string) => {
    await app.unlink(id);
    setAsking(false);
    onClose();
  });

  return (
    <>
      <Dialog
        open={found !== null}
        onClose={onClose}
        title={game?.name ?? ""}
        hideTitle
        size="lg"
        className="game"
        closeLabel={t("common.close")}
        onOpened={(panel) => travel(origin, panel.querySelector("[data-cover]"))}
      >
        {game ? <GameView key={game.id} game={game} onAccount={onAccount} onUnlink={() => setAsking(true)} /> : null}
      </Dialog>
      <Dialog
        open={asking && found !== null}
        onClose={() => setAsking(false)}
        title={t("game.unlink.title", { name: game?.name ?? "" })}
        size="sm"
        closeLabel={t("common.close")}
        footer={
          <>
            <Button data-autofocus="" onClick={() => setAsking(false)}>{t("game.unlink.keep")}</Button>
            <Button variant="danger" busy={unlink.busy} onClick={() => game && void unlink.run(game.id)}>{t("game.unlink")}</Button>
          </>
        }
      >
        <div className="stack">
          <p>{t("game.unlink.body")}</p>
          {game?.source === "quiver" ? <p className="muted">{t("game.unlink.quiver")}</p> : null}
          {unlink.error ? <ErrorNotice error={unlink.error} /> : null}
        </div>
      </Dialog>
    </>
  );
}

function GameView({ game, onAccount, onUnlink }: { game: Game; onAccount: () => void; onUnlink: () => void }) {
  const { t, date, time } = useI18n();
  const app = useApp();
  const loaded = useAppState((s) => s.sets[game.id]);
  const account = useAppState((s) => s.account !== null);
  const session = useAppState((s) => s.sessions.find((x) => x.game?.id === game.id) ?? null);
  const lastUnlock = useAppState((s) => s.lastUnlock);
  // Only what unlocks while this is open moves.
  const [seen] = useState(lastUnlock);
  const fresh = lastUnlock && lastUnlock !== seen && lastUnlock.gameId === game.id ? lastUnlock.achievement.id : null;
  const launch = useTask(app.launch);
  const [started, setStarted] = useState(false);
  const link = useTask(async () => {
    const path = await app.client.transport.pick("file", t("game.rom.pick", { name: game.name }));
    if (path) await app.linkRom(game.id, path);
  });

  const askable = account && (game.ra !== null || (game.rom !== null && game.rom.status !== "missing"));
  const { loadSet } = app;
  const romPath = game.rom?.path;
  useEffect(() => {
    if (askable) void loadSet(game.id);
  }, [askable, loadSet, game.id, romPath]);

  const set = loaded?.value ?? null;
  const total = set?.achievements.length ?? 0;
  const native = game.executable !== null && game.runner === "native";
  const facts = [
    game.console?.name,
    game.kind === "unknown" ? null : t(`kind.${game.kind}`),
    game.play_time > 0 ? t("game.played", { time: time(game.play_time) }) : t("game.played.never"),
    session ? t("need.live") : game.last_played ? t("game.lastPlayed", { date: date(game.last_played) }) : null,
  ].filter((fact) => fact !== null && fact !== undefined);

  return (
    <article>
      <Hero className="game__hero" name={game.name} src={game.art.hero} />
      <div className="game__head">
        <div className="game__cover" data-cover=""><Cover name={game.name} src={game.art.capsule} /></div>
        <div className="game__intro">
          <h2>{game.name}</h2>
          <ul className="facts">{facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>
          {set && total > 0 ? (
            <div className="game__score">
              <span className="game__fraction u-count" aria-hidden="true">{set.unlocked}/{total}</span>
              <div className="game__meter">
                <Progress label={t("game.achievements")} value={set.unlocked} max={total} valueText={t("need.progress", { unlocked: set.unlocked, total })} mastery />
                <p>
                  {t("game.earned", { earned: set.earned_points, total: set.total_points })}
                  {set.unlocked === total ? <strong className="gold">{t("game.completed")}</strong> : null}
                </p>
              </div>
            </div>
          ) : null}
          <div className="game__actions">
            {native && !session ? (
              <Button
                variant="primary"
                icon={<Icon name="play" size={16} />}
                busy={launch.busy}
                onClick={() => void launch.run(game.id).then(setStarted)}
              >
                {t("game.play")}
              </Button>
            ) : null}
            {game.ra ? <External href={LINKS.game(game.ra.game_id)}>{t("game.onRa")}</External> : null}
            {started && !session ? <span className="muted" role="status">{t("game.play.started")}</span> : null}
          </div>
          {!native && !session ? (
            <p className="game__hint muted">{game.runner === "proton" ? t("game.play.windows") : t("game.play.none")}</p>
          ) : null}
        </div>
      </div>

      <div className="game__body">
        {launch.error ? <ErrorNotice error={launch.error} /> : null}
        <SupportNotice game={game} />

        {game.support !== "unsupported" && (game.support !== "unknown" || game.ra) ? (
          <section className="set" aria-labelledby="set-title">
            <h3 id="set-title">{t("game.achievements")}</h3>
            <SetBody game={game} account={account} loaded={loaded} fresh={fresh} onAccount={onAccount} onRetry={() => void loadSet(game.id)} />
          </section>
        ) : null}

        <section className="files" aria-labelledby="files-title">
          <h3 id="files-title">{t("game.files")}</h3>
          <dl>
            <div>
              <dt>{t("game.files.rom")}</dt>
              <dd>
                {game.rom ? <Path path={game.rom.path} /> : <span className="muted">{t("game.files.none")}</span>}
                {game.rom ? (
                  <span className="files__state" data-bad={game.rom.status === "missing" || game.rom.status === "unmatched" ? "" : undefined}>
                    {t(`game.rom.${game.rom.status}`)}
                  </span>
                ) : null}
              </dd>
              <Button size="sm" busy={link.busy} onClick={() => void link.run()}>{game.rom ? t("common.change") : t("game.rom.link")}</Button>
            </div>
            <div>
              <dt>{t("game.files.program")}</dt>
              <dd>{game.executable ? <Path path={game.executable} /> : <span className="muted">{t("game.files.none")}</span>}</dd>
            </div>
          </dl>
          {link.error ? <ErrorNotice error={link.error} /> : null}
        </section>

        <footer className="game__unlink">
          <p className="muted">{t("game.unlink.note")}</p>
          <Button variant="danger" size="sm" icon={<Icon name="unlink" size={16} />} onClick={onUnlink}>{t("game.unlink")}</Button>
        </footer>
      </div>
    </article>
  );
}

function SetBody({ game, account, loaded, fresh, onAccount, onRetry }: {
  game: Game;
  account: boolean;
  loaded: Loaded<AchievementSet> | undefined;
  fresh: number | null;
  onAccount: () => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const none = (body: string, actions?: ReactNode) => (
    <Notice title={t("game.none.title")} actions={actions}><p>{body}</p></Notice>
  );
  if (!account) {
    return none(t("game.none.account"), <Button size="sm" onClick={onAccount}>{t("library.connect")}</Button>);
  }
  const set = loaded?.value;
  if (set) {
    return (
      <>
        {loaded.state === "error" ? <ErrorNotice error={loaded.error} title={t("game.achievements.stale")} onRetry={onRetry} /> : null}
        {set.achievements.length > 0 ? <Achievements set={set} fresh={fresh} /> : none(t("game.none.empty"))}
      </>
    );
  }
  if (loaded?.state === "error") {
    if (loaded.error.code === "not_found") return none(t("game.none.notFound"));
    return <ErrorNotice error={loaded.error} title={t("game.achievements.error")} onRetry={onRetry} />;
  }
  if (!game.ra && !game.rom) return none(t("game.none.rom"));
  if (!game.ra && game.rom?.status === "missing") return none(t("game.rom.missing"));
  return (
    <div className="wall wall--ghost" role="status">
      <span className="u-visually-hidden">{t("game.achievements.loading")}</span>
      <div className="wall__badges" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <span key={i} />)}</div>
    </div>
  );
}
