import { Dialog, Icon, IconButton, RarityBadge, Swap, TierLabel, tierOf } from "@unlockd/ui";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { whoHasIt } from "../i18n/share";
import { LINKS } from "../links";
import { useNav } from "../nav";
import { useApp, useAppState } from "../state/context";
import { useLive } from "../state/live";
import type { Shown, ShownItem } from "../state/shown";
import { AchievementTalk, REST, type Tab } from "./AchievementTalk";
import { External } from "./External";

export interface AchievementDialogProps {
  shown: Shown | null;
  /** Null closes it. */
  onShow: (shown: Shown | null) => void;
}

/** Where an achievement is on the page. The wall comes after what is within reach, and wins. */
const placeOn = (id: number) => [...document.querySelectorAll<HTMLElement>(`.page [data-achievement="${id}"]`)].at(-1);

/** Everything about one achievement. The arrows walk the others in the order they had on the page. */
export function AchievementDialog({ shown, onShow }: AchievementDialogProps) {
  const { t } = useI18n();
  const items = shown?.items ?? [];
  const at = items.findIndex((item) => item.achievement.id === shown?.id);
  const item = items[at];

  // The badge that was pressed belongs to the achievement it opened, not to the ones walked to.
  const first = useRef<Shown | null>(null);
  const showing = useRef<Shown | null>(null);
  const wasOpen = useRef(false);
  if (shown) {
    if (!wasOpen.current) first.current = shown;
    showing.current = shown;
  }
  wasOpen.current = shown !== null;
  const home = (): Element | null => {
    if (!showing.current) return null;
    const { id } = showing.current;
    const origin = first.current?.id === id ? first.current.origin : null;
    return origin?.isConnected ? origin : placeOn(id)?.querySelector(".u-rarity") ?? null;
  };

  const side = useRef<"left" | "right">("right");
  const walk = (step: 1 | -1) => {
    const next = items[at + step];
    if (!shown || !next) return;
    side.current = step === 1 ? "right" : "left";
    const { id } = next.achievement;
    onShow({ ...shown, id });
    // The page follows behind, so that the badge has a place to go back to.
    placeOn(id)?.scrollIntoView({ block: "nearest" });
  };
  const step = useRef(walk);
  step.current = walk;
  const open = item !== undefined;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      step.current(event.key === "ArrowRight" ? 1 : -1);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  const [tab, setTab] = useState<Tab>("comments");
  return (
    <Dialog
      open={open}
      onClose={() => onShow(null)}
      title={item?.achievement.title ?? ""}
      hideTitle
      className="ach"
      closeLabel={t("common.close")}
      origin={home}
      onOpened={(panel) => {
        // The browser gives the focus back to the badge that was pressed. You may be on another one.
        panel.closest("dialog")?.addEventListener("close", () => {
          if (!showing.current || showing.current.id === first.current?.id) return;
          const place = placeOn(showing.current.id);
          (place?.matches("[tabindex], button") ? place : place?.querySelector("button"))?.focus({ preventScroll: true });
        }, { once: true });
      }}
    >
      {item ? (
        <>
          {items.length > 1 ? (
            <>
              <Step to="previous" end={at === 0} onStep={() => walk(-1)} />
              <Step to="next" end={at === items.length - 1} onStep={() => walk(1)} />
            </>
          ) : null}
          <Swap id={item.achievement.id} from={side.current}><Facts item={item} /></Swap>
          <Below item={item} tab={tab} onTab={setTab} />
        </>
      ) : null}
    </Dialog>
  );
}

/** At the ends it stays, so that the focus is not lost. */
function Step({ to, end, onStep }: { to: "previous" | "next"; end: boolean; onStep: () => void }) {
  const { t } = useI18n();
  return (
    <IconButton
      className={`ach__step ach__step--${to}`}
      size="lg"
      label={t(`achievement.${to}`)}
      icon={<Icon name={to === "next" ? "chevron-right" : "chevron-left"} />}
      side={to === "next" ? "right" : "left"}
      aria-disabled={end}
      onClick={onStep}
    />
  );
}

/** The newest version of an achievement, which may have been opened from an older list. */
function useNewest({ achievement, ra }: ShownItem) {
  const { known, players } = useAppState((s) => {
    const sets = [s.raSets[ra.game_id], ...Object.values(s.sets)].flatMap((l) => (l?.value?.ra.game_id === ra.game_id ? [l.value] : []));
    const versions = sets.flatMap((set) => set.achievements.filter((a) => a.id === achievement.id));
    return {
      known: versions.find((a) => a.unlocked) ?? versions[0] ?? achievement,
      players: sets.find((set) => set.players !== null)?.players ?? null,
    };
  });
  return { a: achievement.unlocked && !known.unlocked ? achievement : known, players };
}

/** The first look: one badge and four facts. */
function Facts({ item }: { item: ShownItem }) {
  const i18n = useI18n();
  const { t, lang, date } = i18n;
  const { a, players } = useNewest(item);
  const detail = useAppState((s) => s.details[a.id]?.value ?? null);
  const play = useLive().includes(a.id);
  const tier = tierOf(a.rarity);
  const who = whoHasIt(a.rarity, detail?.unlocks ?? a.unlocks, detail?.players || players, i18n);
  return (
    <div className="ach__facts">
      <RarityBadge
        key={play ? "live" : "still"}
        data-travel=""
        className="ach__badge"
        tier={tier}
        size={192}
        src={a.badge_url}
        lockedSrc={a.badge_locked_url}
        locked={!a.unlocked}
        play={play}
        loading="eager"
      />
      <div className="ach__text">
        <TierLabel tier={tier} lang={lang} />
        {/* The dialog is already called this. */}
        <p className="ach__title" data-long={a.title.length > 40 ? "" : undefined} aria-hidden="true">{a.title}</p>
        <p className="ach__what">{a.description}</p>
        <div className="ach__when">
          <p className="ach__points"><span className="u-count">{a.points}</span> {t("points.unit", { n: a.points })}</p>
          {who ? <p>{who}</p> : null}
          <p>{!a.unlocked ? t("achievement.missing") : a.unlocked_at ? t("achievement.unlockedOn", { date: date(a.unlocked_at) }) : t("achievement.unlocked")}</p>
        </div>
      </div>
    </div>
  );
}

/** What is left to know, and where. Without the switch or without a key it is a single line. */
function Below({ item, tab, onTab }: { item: ShownItem; tab: Tab; onTab: (tab: Tab) => void }) {
  const { t, date } = useI18n();
  const nav = useNav();
  const { loadDetail } = useApp();
  const { a, players } = useNewest(item);
  const { community, web } = useAppState((s) => ({ community: s.community, web: s.account?.web_api ?? false }));
  const detail = useAppState((s) => s.details[a.id]?.value ?? null);
  const { id } = a;
  const { game_id } = item.ra;
  const round = useAppState((s) => s.round);
  const wanted = web && (community || a.unlocks === null || players === null);
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => void loadDetail(game_id, id), REST);
    return () => clearTimeout(timer);
  }, [wanted, loadDetail, game_id, id, round]);

  return (
    <>
      {community && web ? <AchievementTalk id={id} tab={tab} onTab={onTab} /> : null}
      <footer className="ach__foot">
        {!web ? (
          <p>
            {t(community ? "achievement.key.community" : "achievement.key.counts")}{" "}
            <button type="button" className="link" onClick={() => nav.go({ page: "settings", section: "account" })}>{t("achievement.key.add")}</button>
          </p>
        ) : community && detail?.author && detail.created_at ? (
          <p title={detail.modified_at ? t("achievement.modified", { date: date(detail.modified_at) }) : undefined}>
            {t("achievement.author", { author: detail.author, date: date(detail.created_at) })}
          </p>
        ) : null}
        <External href={LINKS.achievement(id)}>{t("achievement.onRa")}</External>
      </footer>
    </>
  );
}
