import { Button, Tabs } from "@unlockd/ui";
import { useCallback, useEffect, useMemo } from "react";
import type { RaGame } from "../client/types";
import { Arriving, useSettled } from "../components/Arriving";
import { ErrorNotice } from "../components/Notice";
import { WebKeyForm } from "../components/WebKeyForm";
import { useI18n } from "../i18n";
import { useKept, useNav } from "../nav";
import { useApp, useAppState } from "../state/context";
import { goals as goalsOf, rarest } from "../state/profile";
import { Games } from "./profile/Games";
import { Goals, GoalsGhost, WeekLine } from "./profile/Goals";
import { PLACES, Room, Showcase } from "./profile/Room";
import { Timeline } from "./profile/Timeline";

/** Opens a game that you have played, wherever it is. `cover` travels. */
export type OpenPlayed = (ra: RaGame, cover: Element | null) => void;

/** Who you are on RetroAchievements: your best, what is within reach, and everything before it. */
export function Profile({ onAccount }: { onAccount: () => void }) {
  const account = useAppState((s) => s.account);
  const ready = useAppState((s) => s.ready);
  if (account) return <Mine key={account.username} />;
  return ready ? <Nobody onAccount={onAccount} /> : <Waiting />;
}

/** The daemon has not said yet who you are. */
function Waiting() {
  const { t } = useI18n();
  return (
    <div className="profile" role="status">
      <span className="u-visually-hidden">{t("common.loading")}</span>
      <div className="room" aria-hidden="true"><div className="room__head room__head--ghost"><i /><i /></div></div>
      <Showcase pieces={null} label={t("profile.showcase")} note="" />
    </div>
  );
}

function Nobody({ onAccount }: { onAccount: () => void }) {
  const { t } = useI18n();
  return (
    <div className="profile">
      <div className="room">
        <header className="room__head room__head--nobody" data-glide="">
          <h1 tabIndex={-1}>{t("profile.nobody.title")}</h1>
        </header>
      </div>
      <Showcase pieces={[]} label={t("profile.showcase")} note="" />
      <div className="profile__invite" data-glide="">
        <p>{t("profile.nobody.body")}</p>
        <Button variant="primary" size="lg" onClick={onAccount}>{t("library.connect")}</Button>
      </div>
    </div>
  );
}

function Mine() {
  const { t } = useI18n();
  const app = useApp();
  const nav = useNav();
  const settled = useSettled();
  const s = useAppState((state) => ({
    account: state.account!, server: state.server, games: state.games, progress: state.progress, sets: state.sets,
    profile: state.profile, played: state.profileGames, unlocks: state.unlocks, week: state.week,
  }));
  const { account, games: shelf, progress } = s;
  const key = account.web_api;
  const offline = s.server === "offline";
  const [tab, setTab] = useKept<"games" | "timeline">("tab", "games");

  const load = useCallback(async () => {
    // The daemon asks for one thing at a time, so what is seen first goes first.
    if (key) await Promise.all([app.loadProfile(), app.loadProfileGames(), app.loadWeek(), app.loadUnlocks()]);
    await app.loadShelfSets();
  }, [app, key]);
  const round = useAppState((state) => state.round);
  // Also when RetroAchievements is back: what is recent is not asked for again.
  useEffect(() => void load(), [load, offline, round]);

  const open = useCallback<OpenPlayed>((ra, cover) => {
    const own = app.store.get().games?.find((g) => g.ra?.game_id === ra.game_id);
    nav.go(own ? { page: "game", id: own.id } : { page: "ra", game_id: ra.game_id, title: ra.title }, cover);
  }, [app, nav]);

  const unlocks = s.unlocks?.value?.unlocks;
  const pieces = useMemo(
    () => rarest(unlocks ?? [], Object.values(s.sets).flatMap((l) => (l.value ? [l.value] : [])), PLACES), [unlocks, s.sets],
  );
  // What the shelf knows would only be corrected a moment later.
  const waiting = key && !s.played?.value && s.played?.state !== "error";
  const goals = useMemo(
    () => (waiting ? [] : goalsOf(s.played?.value ?? null, shelf ?? [], progress)), [waiting, s.played, shelf, progress],
  );

  const failed = [s.profile, s.played, s.unlocks?.value ? null : s.unlocks].find((l) => l?.state === "error");
  const error = failed?.state === "error" ? failed.error : null;
  const rejected = error?.code === "auth_failed";
  const looking = key && !s.unlocks?.value && s.unlocks?.state !== "error";
  const nothing = s.played?.state === "error" && !s.played.value && s.unlocks?.state === "error" && !s.unlocks.value;
  const started = pieces.length > 0 || (s.played?.value?.length ?? 0) > 0;

  // A ledge that fills up is worth waiting for, unless the shelf has enough for it already.
  const bare = looking && pieces.length < PLACES;
  const shelfHas = Object.values(s.sets).some((l) => l.value?.unlocked);
  const note = looking ? t("profile.showcase.looking")
    : pieces.length === 0 ? (error ? "" : t("profile.showcase.empty"))
    : unlocks?.length ? t(shelfHas ? "profile.showcase.both" : "profile.showcase.latest", { n: unlocks.length })
    : t("profile.showcase.shelf");

  return (
    <div className="profile">
      <Room account={account} profile={s.profile?.value ?? null} />
      {pieces.length > 0 || !error ? <Showcase pieces={bare ? null : pieces} label={t("profile.showcase")} note={note} /> : null}

      {error && !rejected ? (
        <Arriving still={!settled()}>
          <ErrorNotice error={error} title={t(s.played?.value ? "profile.stale" : "profile.failed")} onRetry={() => void load()} />
        </Arriving>
      ) : null}
      {rejected ? <KeyWanted rejected /> : null}

      {waiting ? <GoalsGhost /> : <Goals goals={goals} onOpen={open} />}
      {key && s.played?.state === "ready" && goals.length === 0 ? (
        <p className="profile__done" data-glide="">{t(started ? "profile.goals.done" : "profile.goals.none")}</p>
      ) : null}
      {s.week?.value ? <WeekLine week={s.week.value} /> : key && s.week?.state !== "ready" && s.week?.state !== "error" ? <div className="week week--ghost" aria-hidden="true"><i /><i /></div> : null}

      {!key ? <KeyWanted rejected={false} /> : null}
      {key && !rejected && !nothing ? (
        <div className="profile__all" data-glide="">
          <Tabs
            label={t("profile.tabs")} value={tab} onValueChange={setTab}
            tabs={[
              { value: "games", label: t("profile.games"), count: s.played?.value?.length ?? null },
              { value: "timeline", label: t("profile.timeline") },
            ]}
          >
            {tab === "games" ? (
              s.played?.value ? <Games games={s.played.value} onOpen={open} /> : <Pending failed={s.played?.state === "error"} />
            ) : (
              s.unlocks?.value ? <Timeline loaded={s.unlocks} onOpen={open} /> : <Pending failed={s.unlocks?.state === "error"} />
            )}
          </Tabs>
        </div>
      ) : null}
    </div>
  );
}

function Pending({ failed }: { failed: boolean }) {
  const { t } = useI18n();
  if (failed) return <p className="muted">{t("profile.missing")}</p>;
  return (
    <div role="status" className="pending">
      <span className="u-visually-hidden">{t("common.loading")}</span>
      {Array.from({ length: 5 }, (_, i) => <span key={i} aria-hidden="true"><i /><i /></span>)}
    </div>
  );
}

/** What a web API key adds and how to get one. Only here, and gone once there is one. */
function KeyWanted({ rejected }: { rejected: boolean }) {
  const { t } = useI18n();
  return (
    <section className="key" aria-labelledby="key-title" data-glide="">
      <div className="key__why">
        <h2 id="key-title">{t(rejected ? "profile.key.rejected" : "profile.key")}</h2>
        <p>{t(rejected ? "webkey.rejected" : "profile.key.body")}</p>
        {rejected ? null : <p className="muted">{t("webkey.where")}</p>}
      </div>
      <WebKeyForm onDone={() => document.querySelector<HTMLElement>(".page h1")?.focus()} />
    </section>
  );
}
