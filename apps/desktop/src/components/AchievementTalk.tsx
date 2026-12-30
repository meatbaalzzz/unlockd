import { Tabs } from "@unlockd/ui";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useI18n } from "../i18n";
import { useApp, useAppState } from "../state/context";
import { Answer, Comments, Face, When } from "./People";

export type Tab = "comments" | "recent";

/** Long enough to walk past an achievement without asking about it. */
export const REST = 250;

/** What other players said about an achievement and who got it last. Asks for the tab you are on. */
export function AchievementTalk({ id, tab, onTab }: { id: number; tab: Tab; onTab: (tab: Tab) => void }) {
  const { t } = useI18n();
  const { loadComments, moreComments, loadRecent } = useApp();
  const root = useRef<HTMLDivElement>(null);
  const comments = useAppState((s) => s.comments[id]);
  const recent = useAppState((s) => s.recent[id]);
  const me = useAppState((s) => s.account?.username);
  const round = useAppState((s) => s.round);

  useEffect(() => {
    const timer = setTimeout(() => void (tab === "comments" ? loadComments(id) : loadRecent(id)), REST);
    return () => clearTimeout(timer);
  }, [id, tab, loadComments, loadRecent, round]);
  useLayoutEffect(() => {
    const panel = root.current?.querySelector('[role="tabpanel"]');
    if (panel) panel.scrollTop = 0;
  }, [id, tab]);

  return (
    <div ref={root} className="ach__talk">
      <Tabs
        label={t("achievement.talk")}
        value={tab}
        onValueChange={onTab}
        tabs={[{ value: "comments", label: t("achievement.comments") }, { value: "recent", label: t("achievement.recent") }]}
      >
        {tab === "comments" ? (
          <Comments loaded={comments} name={id} onLoad={() => void loadComments(id, true)} onMore={() => void moreComments(id)} />
        ) : (
          <Answer
            loaded={recent}
            name={id}
            onRetry={() => void loadRecent(id, true)}
            ghost={<ul className="lately">{[70, 100, 82, 94, 76].map((width) => (
              <li key={width} className="lately__one lately__one--ghost"><i /><i style={{ width }} /></li>
            ))}</ul>}
          >
            {(unlocks) => unlocks.length === 0 ? <p className="muted">{t("achievement.recent.none")}</p> : (
              <ul className="lately">
                {unlocks.map(({ user, avatar_url, at, hardcore }) => (
                  <li key={`${user}.${at}`} className="lately__one">
                    <Face src={avatar_url} />
                    <strong>{user === me ? t("achievement.recent.you") : user}</strong>
                    {hardcore ? <span className="muted">{t("achievement.recent.hardcore")}</span> : null}
                    <When at={at} />
                  </li>
                ))}
              </ul>
            )}
          </Answer>
        )}
      </Tabs>
    </div>
  );
}
