import { Badge, Icon, Led, Wordmark, type IconName, type LedState } from "@unlockd/ui";
import { useState, type FocusEvent, type PointerEvent } from "react";
import { useI18n, type Key } from "./i18n";
import { MENU, type Place } from "./routes";
import type { AppState } from "./state/app";
import { useAppState } from "./state/context";

const ICON: Record<Place, IconName> = { library: "library", profile: "user", integrations: "integrations", settings: "settings" };

export interface RailProps {
  /** The place the page on screen belongs to. */
  home: Place;
  /** False on a page further in, which is not the place itself. */
  exact: boolean;
  folded: boolean;
  onFold: () => void;
  onGo: (place: Place) => void;
  /** From who you are, at the bottom. */
  onProfile: () => void;
  /** The same place while there is nobody connected. */
  onAccount: () => void;
}

/** Folded, it is a column of icons, and each says its name when pointed at or focused. */
export function Rail({ home, exact, folded, onFold, onGo, onProfile, onAccount }: RailProps) {
  const { t, number } = useI18n();
  const account = useAppState((s) => s.account);
  const ready = useAppState((s) => s.ready);
  const [tip, setTip] = useState<{ text: string; at: number } | null>(null);

  const point = ({ target, type }: PointerEvent | FocusEvent) => {
    const spot = (target as Element).closest<HTMLElement>("[data-tip]");
    // A click focuses too, and would leave the name behind.
    if (!spot || (type === "focus" && !spot.matches(":focus-visible"))) return setTip(null);
    const { top, height } = spot.getBoundingClientRect();
    setTip({ text: spot.dataset["tip"]!, at: top + height / 2 });
  };

  return (
    <>
      <div
        className="rail"
        data-folded={folded ? "" : undefined}
        onPointerOver={point}
        onPointerLeave={() => setTip(null)}
        onFocus={point}
        onBlur={() => setTip(null)}
        onClick={() => setTip(null)}
      >
        <div className="rail__in">
          <Wordmark size={24} />
          <nav aria-label={t("nav.label")}>
            <span className="rail__mark" aria-hidden="true" style={{ transform: `translateY(${MENU.indexOf(home) * 42}px)` }} />
            <ul className="rail__nav">
              {MENU.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    className="rail__item"
                    data-tip={t(`nav.${id}`)}
                    data-on={id === home ? "" : undefined}
                    aria-current={id === home ? (exact ? "page" : "true") : undefined}
                    onClick={() => onGo(id)}
                  >
                    <Icon name={ICON[id]} />
                    <span className="rail__label">{t(`nav.${id}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="rail__fold">
            <button
              type="button"
              className="rail__item"
              data-tip={t(folded ? "nav.unfold" : "nav.fold")}
              aria-expanded={!folded}
              aria-keyshortcuts="Control+B"
              onClick={onFold}
            >
              <FoldIcon />
              <span className="rail__label">{t(folded ? "nav.unfold" : "nav.fold")}</span>
            </button>
          </div>
          <div className="rail__foot">
            {ready ? (
              <button
                type="button"
                className="rail__account"
                onClick={account ? onProfile : onAccount}
                data-tip={account ? account.display_name : t("nav.connect")}
                aria-label={account ? t("nav.account", { name: account.display_name }) : undefined}
              >
                {account ? <Badge src={account.avatar_url} size={32} loading="eager" /> : <span className="rail__nobody"><Icon name="user" size={18} /></span>}
                {account ? (
                  <span className="rail__label rail__who">
                    <span>{account.display_name}</span>
                    <span className="rail__points"><span className="u-count">{number(account.softcore_points)}</span> {t("points.unit", { n: account.softcore_points })}</span>
                  </span>
                ) : (
                  <span className="rail__label rail__who">{t("nav.connect")}</span>
                )}
              </button>
            ) : null}
            <Power />
          </div>
        </div>
      </div>
      {folded && tip ? <span key={tip.text} className="rail__tip" style={{ top: tip.at }} aria-hidden="true"><span>{tip.text}</span></span> : null}
    </>
  );
}

/** The window with its rail. */
function FoldIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" style={{ flex: "none" }}>
      <path d="M3 4h14v12H3zM8 4v12" />
    </svg>
  );
}

function power(s: Pick<AppState, "connection" | "sessions" | "account" | "server" | "ready" | "failed">): { led: LedState; key: Key; game?: string } {
  if (s.connection.state === "up" && s.failed) return { led: "offline", key: "led.failed" };
  if (s.connection.state === "starting" || (s.connection.state === "up" && !s.ready)) return { led: "standby", key: "led.starting" };
  if (s.connection.state !== "up") return { led: "offline", key: "led.stopped" };
  const playing = s.sessions.find((x) => x.state === "active");
  if (playing) return { led: "live", key: "led.playing", game: playing.game?.name ?? playing.port_name };
  const stuck = s.sessions.find((x) => x.state === "error" || x.state === "not_logged_in");
  if (stuck) return { led: "standby", key: "led.attention", game: stuck.game?.name ?? stuck.port_name };
  if (!s.account) return { led: "standby", key: "led.noAccount" };
  if (s.server === "offline") return { led: "standby", key: "led.offline" };
  return { led: "standby", key: "led.idle" };
}

/** The power light and one line about what the daemon is doing. */
function Power() {
  const { t } = useI18n();
  const { led, key, game } = useAppState(power);
  const text = t(key, game ? { game } : {});
  return (
    <p className="rail__power" role="status" data-tip={text}>
      <Led state={led} />
      <span className="rail__label">{text}</span>
    </p>
  );
}
