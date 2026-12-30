import { Button, Dialog, Icon } from "@unlockd/ui";
import { useEffect, useState } from "react";
import type { Game as LibraryGame } from "../client/types";
import { External } from "../components/External";
import { GameHead } from "../components/GameHead";
import { GameTalk } from "../components/GameTalk";
import { ErrorNotice } from "../components/Notice";
import { Path } from "../components/PathField";
import { SetSection } from "../components/SetSection";
import { SupportNotice } from "../components/SupportNotice";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import { useNav } from "../nav";
import { useApp, useAppState, useTask } from "../state/context";

/** A game of the library. When it leaves the library, so does the page. */
export function Game({ id, onAccount }: { id: string; onAccount: () => void }) {
  const nav = useNav();
  const game = useAppState((s) => s.games?.find((g) => g.id === id) ?? null);
  const gone = useAppState((s) => s.games !== null) && !game;
  useEffect(() => {
    if (gone) nav.leave();
  }, [gone, nav]);
  return game ? <GameView game={game} onAccount={onAccount} /> : null;
}

function GameView({ game, onAccount }: { game: LibraryGame; onAccount: () => void }) {
  const { t, date, time } = useI18n();
  const app = useApp();
  const loaded = useAppState((s) => s.sets[game.id]);
  const account = useAppState((s) => s.account !== null);
  const webApi = useAppState((s) => s.account?.web_api ?? false);
  const session = useAppState((s) => s.sessions.find((x) => x.game?.id === game.id) ?? null);
  const launch = useTask(app.launch);
  const [started, setStarted] = useState(false);

  const askable = account && (game.ra !== null || (game.rom !== null && game.rom.status !== "missing"));
  const { loadSet } = app;
  const romPath = game.rom?.path;
  const round = useAppState((s) => s.round);
  useEffect(() => {
    if (askable) void loadSet(game.id);
    // With a web key the same question gets a fuller answer.
  }, [askable, loadSet, game.id, romPath, webApi, round]);

  const native = game.executable !== null && game.runner === "native";
  const none = !account ? { body: t("game.none.account"), actions: <Button size="sm" onClick={onAccount}>{t("library.connect")}</Button> }
    : askable ? null
    : { body: game.rom ? t("game.rom.missing") : t("game.none.rom") };

  return (
    <article className="game">
      <GameHead
        name={game.name}
        gameId={game.ra?.game_id ?? null}
        art={game.art}
        set={account ? loaded?.value ?? null : null}
        waiting={askable && loaded?.state !== "error"}
        facts={[
          game.console?.name,
          game.kind === "unknown" ? null : t(`kind.${game.kind}`),
          game.play_time > 0 ? t("game.played", { time: time(game.play_time) }) : t("game.played.never"),
          session ? t("need.live") : game.last_played ? t("game.lastPlayed", { date: date(game.last_played) }) : null,
        ]}
      >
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
      </GameHead>

      <div className="game__body" data-glide="">
        {launch.error ? <ErrorNotice error={launch.error} /> : null}
        <SupportNotice game={game} />
        {game.support !== "unsupported" && (game.support !== "unknown" || game.ra) ? (
          <SetSection
            loaded={loaded}
            none={none}
            unknown={t("game.none.notFound")}
            reach={game.support === "ready" || game.support === "live"}
            onRetry={() => void loadSet(game.id)}
          />
        ) : null}
        <Files game={game} />
        {game.ra ? <GameTalk gameId={game.ra.game_id} ready={none !== null || Boolean(loaded?.value) || loaded?.state === "error"} /> : null}
        <Unlink game={game} />
      </div>
    </article>
  );
}

function Files({ game }: { game: LibraryGame }) {
  const { t } = useI18n();
  const app = useApp();
  const link = useTask(async () => {
    const path = await app.client.transport.pick("file", t("game.rom.pick", { name: game.name }));
    if (path) await app.linkRom(game.id, path);
  });
  return (
    <section className="files" aria-labelledby="files-title">
      <h2 id="files-title">{t("game.files")}</h2>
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
  );
}

function Unlink({ game }: { game: LibraryGame }) {
  const { t } = useI18n();
  const app = useApp();
  const [asking, setAsking] = useState(false);
  // Unlinking takes the game away, and this page with it.
  const unlink = useTask(app.unlink);
  return (
    <footer className="game__unlink">
      <p className="muted">{t("game.unlink.note")}</p>
      <Button variant="danger" size="sm" icon={<Icon name="unlink" size={16} />} onClick={() => setAsking(true)}>{t("game.unlink")}</Button>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t("game.unlink.title", { name: game.name })}
        size="sm"
        closeLabel={t("common.close")}
        footer={
          <>
            <Button data-autofocus="" onClick={() => setAsking(false)}>{t("game.unlink.keep")}</Button>
            <Button variant="danger" busy={unlink.busy} onClick={() => void unlink.run(game.id)}>{t("game.unlink")}</Button>
          </>
        }
      >
        <div className="stack">
          <p>{t("game.unlink.body")}</p>
          {game.source === "quiver" ? <p className="muted">{t("game.unlink.quiver")}</p> : null}
          {unlink.error ? <ErrorNotice error={unlink.error} /> : null}
        </div>
      </Dialog>
    </footer>
  );
}
