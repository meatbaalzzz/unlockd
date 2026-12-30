import { Badge, BadgeUnlock, Button, Led, Progress } from "@unlockd/ui";
import { useEffect, useRef, useState } from "react";
import { Cover, Hero } from "../art/Cover";
import type { Game, Session } from "../client/types";
import { useI18n } from "../i18n";
import { useAppState } from "../state/context";

function useMinutes(since: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((now - since) / 60_000));
}

/** The game being played, at the top of the page: what it is, how far you are, what is left. */
export function LiveStrip({ session, onOpen, onAccount }: {
  session: Session;
  onOpen: (game: Game, cover: Element | null) => void;
  onAccount: () => void;
}) {
  const { t, number } = useI18n();
  const cover = useRef<HTMLDivElement>(null);
  const { game, state } = session;
  const minutes = useMinutes(session.started_at);
  const loaded = useAppState((s) => (game ? s.sets[game.id] : undefined));
  const lastUnlock = useAppState((s) => s.lastUnlock);
  const name = game?.name ?? session.ra?.title ?? session.port_name;
  const active = state === "active";
  const total = session.total;
  const locked = loaded?.value?.achievements.filter((a) => !a.unlocked) ?? [];
  const last = lastUnlock && lastUnlock.gameId === game?.id ? lastUnlock.achievement : null;
  const label = `live-${session.id}`;

  return (
    <section className="live" aria-labelledby={label} data-glide="">
      <Hero className="live__hero" name={name} src={game?.art.hero ?? null} />
      <div className="live__cover" ref={cover}><Cover name={name} src={game?.art.capsule ?? null} spot={`live:${session.id}`} /></div>
      <div className="live__body">
        <p className="live__state">
          <Led state={active ? "live" : "standby"} />
          {active ? t("live.label") : state === "identifying" ? t("live.identifying") : state === "loading" ? t("live.loading") : session.port_name}
          {active ? <span className="u-count">{t("live.minutes", { n: minutes })}</span> : null}
        </p>
        <h2 id={label}>{name}</h2>

        {active && total > 0 ? (
          <>
            <div className="live__progress">
              <span className="u-count" aria-hidden="true">{session.unlocked}/{total}</span>
              <Progress label={t("game.achievements")} value={session.unlocked} max={total} valueText={t("need.progress", { unlocked: session.unlocked, total })} mastery />
            </div>
            {last || locked.length > 0 ? (
              <div className="live__badges">
                {last ? (
                  <div className="live__last">
                    <BadgeUnlock key={last.id} src={last.badge_url} lockedSrc={last.badge_locked_url} size={48} play />
                    <p role="status"><span>{t("live.last")}</span><strong>{last.title}</strong></p>
                  </div>
                ) : null}
                <div className="live__next" aria-hidden="true">
                  {locked.slice(0, 12).map((a) => <Badge key={a.id} src={a.badge_url} lockedSrc={a.badge_locked_url} locked size={48} title={a.title} />)}
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {state === "no_set" ? <p className="live__message">{t("live.no_set")}</p> : null}
        {state === "not_logged_in" ? <p className="live__message">{t("live.not_logged_in")}</p> : null}
        {state === "error" ? <p className="live__message">{t("live.error")}</p> : null}
        {session.message && state !== "no_set" ? <p className="live__detail" lang="en">{session.message}</p> : null}

        <div className="live__foot">
          {state === "not_logged_in" ? <Button variant="primary" size="sm" onClick={onAccount}>{t("library.connect")}</Button> : null}
          {game && active ? (
            <Button size="sm" data-opens={`live:${session.id}`} onClick={() => onOpen(game, cover.current?.querySelector(".cover") ?? null)}>{t("live.open")}</Button>
          ) : null}
          {session.frames > 0 ? (
            <p className="live__frames">
              {t("live.frames", { n: number(session.frames) })},{" "}
              {session.dropped_frames > 0 ? t("live.dropped", { n: session.dropped_frames }) : t("live.dropped.none")}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
