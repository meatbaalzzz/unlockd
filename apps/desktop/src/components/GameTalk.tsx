import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useApp, useAppState } from "../state/context";
import { Comments, Face, When } from "./People";

/** How far below the window it starts to ask. */
const NEAR = "120px";

/** The end of a game's page: who mastered it last and what people say. Nothing without the switch and a key. */
export function GameTalk({ gameId, ready }: {
  gameId: number;
  /** False while what goes above is still coming: until then the page is short and everything is near. */
  ready: boolean;
}) {
  const on = useAppState((s) => s.community && (s.account?.web_api ?? false));
  return on ? <Talk key={gameId} gameId={gameId} ready={ready} /> : null;
}

function Talk({ gameId, ready }: { gameId: number; ready: boolean }) {
  const { t } = useI18n();
  const { loadMasters, loadGameComments, moreGameComments } = useApp();
  const masters = useAppState((s) => s.masters[gameId]);
  const comments = useAppState((s) => s.gameComments[gameId]);
  const root = useRef<HTMLDivElement>(null);
  const round = useAppState((s) => s.round);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = root.current;
    if (!element || !ready || near) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    // The page scrolls inside the window, and a margin only counts around the root.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { root: element.closest(".page"), rootMargin: `0px 0px ${NEAR}` });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, ready]);
  useEffect(() => {
    if (!near) return;
    void loadMasters(gameId);
    void loadGameComments(gameId);
  }, [near, gameId, loadMasters, loadGameComments, round]);

  // The masters go on top: until they are known, or known to be none, there would be a jump.
  const settled = masters !== undefined && (masters.value !== null || masters.state === "error");
  return (
    <div ref={root} className="community" data-waiting={settled ? undefined : ""}>
      {settled && masters.value && masters.value.length > 0 ? (
        <section className="set" aria-labelledby="masters-title">
          <div className="set__head">
            <h2 id="masters-title">{t("achievement.masters")}</h2>
            <p className="muted">{t("achievement.masters.note")}</p>
          </div>
          <ul className="masters">
            {masters.value.map(({ user, avatar_url, at }) => (
              <li key={user}>
                <Face src={avatar_url} />
                <div><strong>{user}</strong><When at={at} /></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {settled ? (
        <section className="set" aria-labelledby="comments-title">
          <h2 id="comments-title">{t("achievement.comments")}</h2>
          <Comments
            loaded={comments}
            name={gameId}
            onLoad={() => void loadGameComments(gameId, true)}
            onMore={() => void moreGameComments(gameId)}
          />
        </section>
      ) : null}
    </div>
  );
}
