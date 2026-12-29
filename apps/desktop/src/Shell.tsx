import { Badge, Button, Dialog, Icon, Led, Wordmark, type IconName, type LedState } from "@unlockd/ui";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Game } from "./client/types";
import { ManualForm } from "./components/ManualForm";
import { Notice } from "./components/Notice";
import { I18nProvider, resolveLang, useI18n } from "./i18n";
import { DaemonDown } from "./screens/DaemonDown";
import { GameModal } from "./screens/GameModal";
import { Integrations } from "./screens/Integrations";
import { Library } from "./screens/Library";
import { Onboarding } from "./screens/Onboarding";
import { Settings, type Section } from "./screens/Settings";
import type { AppState } from "./state/app";
import { useApp, useAppState } from "./state/context";

const PAGES = ["library", "integrations", "settings"] as const;
export type Page = (typeof PAGES)[number];

/** Follows the setting, and the system while the setting says so. */
function useAppearance() {
  const setting = useAppState((s) => (s.settings ?? s.look).appearance);
  useLayoutEffect(() => {
    const dark = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;
    const apply = () => {
      document.documentElement.dataset["appearance"] = setting === "system" ? (dark?.matches ? "bone" : "graphite") : setting;
    };
    apply();
    if (setting !== "system") return;
    dark?.addEventListener("change", apply);
    return () => dark?.removeEventListener("change", apply);
  }, [setting]);
}

export function Shell() {
  useAppearance();
  const lang = resolveLang(useAppState((s) => (s.settings ?? s.look).language));
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return <I18nProvider lang={lang}><Window /></I18nProvider>;
}

function Window() {
  const { t } = useI18n();
  const app = useApp();
  const { connection, ready, onboarded } = useAppState((s) => ({
    connection: s.connection, ready: s.ready, onboarded: s.settings?.onboarded ?? true,
  }));
  const [page, setPage] = useState<Page>("library");
  const [section, setSection] = useState<Section>("account");
  const [again, setAgain] = useState(false);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<{ id: string; origin: Element | null } | null>(null);
  const main = useRef<HTMLElement>(null);

  const go = useCallback((next: Page, nextSection?: Section) => {
    setPage(next);
    if (nextSection) setSection(nextSection);
    setOpen(null);
    setAdding(false);
    main.current?.scrollTo(0, 0);
  }, []);
  const openGame = useCallback((game: Game, origin: Element | null) => setOpen({ id: game.id, origin }), []);
  const openAccount = useCallback(() => go("settings", "account"), [go]);
  const openAdd = useCallback(() => setAdding(true), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = PAGES[Number(event.key) - 1];
      if (event.ctrlKey && !event.altKey && !event.shiftKey && target) {
        event.preventDefault();
        go(target);
      } else if ((event.key === "/" && !(event.target as Element).matches("input, textarea, select")) || (event.ctrlKey && event.key === "f")) {
        const search = document.querySelector<HTMLInputElement>("[data-search]");
        if (!search) return;
        event.preventDefault();
        search.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [go]);

  if (ready && (!onboarded || again) && connection.state === "up") {
    return (
      <Onboarding
        onDone={() => {
          setAgain(false);
          go("library");
        }}
      />
    );
  }

  return (
    <div className="shell">
      <Rail page={page} onPage={go} onAccount={openAccount} />
      <main className="page" ref={main} tabIndex={-1}>
        {!ready && connection.state !== "up" ? (
          <DaemonDown connection={connection} />
        ) : (
          <>
            {connection.state !== "up" ? (
              <div className="page__banner">
                <Notice
                  tone={connection.state === "starting" ? "attention" : "danger"}
                  live
                  title={t(`daemon.${connection.state}.title`)}
                  actions={connection.state === "starting" ? null : <Button size="sm" onClick={app.retry}>{t("daemon.start")}</Button>}
                >
                  <p>{t(`daemon.${connection.state}.body`)}</p>
                  {connection.state === "broken" ? <code>{connection.detail}</code> : null}
                </Notice>
              </div>
            ) : null}
            {page === "library" ? (
              <Library onOpen={openGame} onAdd={openAdd} onQuiver={() => go("integrations")} onAccount={openAccount} />
            ) : null}
            {page === "integrations" ? <Integrations /> : null}
            {page === "settings" ? <Settings section={section} onSection={setSection} onOnboarding={() => setAgain(true)} /> : null}
          </>
        )}
      </main>
      <GameModal gameId={open?.id ?? null} origin={open?.origin ?? null} onClose={() => setOpen(null)} onAccount={openAccount} />
      <Dialog open={adding} onClose={() => setAdding(false)} title={t("add.title")} closeLabel={t("common.close")}>
        <div className="stack">
          <p className="muted">{t("manual.body")}</p>
          <ManualForm onAdded={() => setAdding(false)} />
        </div>
      </Dialog>
    </div>
  );
}

const ICON: Record<Page, IconName> = { library: "library", integrations: "integrations", settings: "settings" };

function Rail({ page, onPage, onAccount }: { page: Page; onPage: (page: Page) => void; onAccount: () => void }) {
  const { t, number } = useI18n();
  const account = useAppState((s) => s.account);
  const ready = useAppState((s) => s.ready);
  return (
    <div className="rail">
      <Wordmark size={24} />
      <nav aria-label={t("nav.label")}>
        <ul className="rail__nav">
          {PAGES.map((id) => (
            <li key={id}>
              <button type="button" aria-current={id === page ? "page" : undefined} onClick={() => onPage(id)}>
                <Icon name={ICON[id]} />
                {t(`nav.${id}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="rail__foot">
        {ready ? (
          <button type="button" className="rail__account" onClick={onAccount} aria-label={account ? t("nav.account", { name: account.display_name }) : undefined}>
            {account ? <Badge src={account.avatar_url} size={32} loading="eager" /> : <span className="rail__nobody"><Icon name="user" size={18} /></span>}
            {account ? (
              <span className="rail__who">
                <span>{account.display_name}</span>
                <span className="rail__points"><span className="u-count">{number(account.softcore_points)}</span> {t("points.unit", { n: account.softcore_points })}</span>
              </span>
            ) : (
              <span className="rail__who">{t("nav.connect")}</span>
            )}
          </button>
        ) : null}
        <Power />
      </div>
    </div>
  );
}

function power(s: Pick<AppState, "connection" | "sessions" | "account" | "server" | "ready" | "failed">): { led: LedState; key: Parameters<ReturnType<typeof useI18n>["t"]>[0]; game?: string } {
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
  return (
    <p className="rail__power" role="status">
      <Led state={led} />
      <span>{t(key, game ? { game } : {})}</span>
    </p>
  );
}
