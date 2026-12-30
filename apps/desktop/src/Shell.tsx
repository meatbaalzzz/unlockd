import { Button, Dialog } from "@unlockd/ui";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AchievementDialog } from "./components/AchievementDialog";
import { ManualForm } from "./components/ManualForm";
import { Notice } from "./components/Notice";
import { I18nProvider, resolveLang, useI18n } from "./i18n";
import { glide } from "./motion";
import { Nav, NavProvider, useNav } from "./nav";
import { Page } from "./Page";
import { Rail } from "./Rail";
import { homeOf, MENU, placeOf, type Route } from "./routes";
import { DaemonDown } from "./screens/DaemonDown";
import { Game } from "./screens/Game";
import { Integrations } from "./screens/Integrations";
import { Library } from "./screens/Library";
import { Onboarding } from "./screens/Onboarding";
import { Profile } from "./screens/Profile";
import { RaGame } from "./screens/RaGame";
import { Settings } from "./screens/Settings";
import { useApp, useAppState } from "./state/context";
import { ShowProvider, type Shown } from "./state/shown";
import { useStore } from "./state/store";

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

export function Shell({ start }: { start?: Route }) {
  useAppearance();
  const lang = resolveLang(useAppState((s) => (s.settings ?? s.look).language));
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const [nav] = useState(() => new Nav(start));
  return (
    <I18nProvider lang={lang}>
      <NavProvider value={nav}><Window /></NavProvider>
    </I18nProvider>
  );
}

/** Below this the rail takes too much of the window to start open. */
const NARROW = 1100;

function useFold(): [folded: boolean, toggle: () => void] {
  const app = useApp();
  const [folded, setFolded] = useState(() => innerWidth < NARROW || app.store.get().folded);
  const toggle = useCallback(() => {
    const page = document.querySelector(".page__in");
    const marked = [...(page?.querySelectorAll<HTMLElement>("[data-glide]") ?? [])];
    glide(marked.length > 0 ? marked : ([...(page?.children ?? [])] as HTMLElement[]), () => flushSync(() => setFolded((now) => !now)));
  }, []);
  useEffect(() => {
    // In a narrow window it is about the window, not about what you like.
    if (innerWidth >= NARROW) app.fold(folded);
  }, [app, folded]);
  return [folded, toggle];
}

/** Back with Alt and the left arrow, Escape or the side button of the mouse; Ctrl with a number, B or F. */
function useShortcuts(fold: () => void) {
  const nav = useNav();
  useEffect(() => {
    const busy = () => document.querySelector("dialog[open]") !== null;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || busy()) return;
      const { key, altKey, ctrlKey, shiftKey } = event;
      const writing = (event.target as Element).matches("input:not([type=radio], [type=checkbox], [type=range]), textarea, select");
      const place = MENU[Number(key) - 1];
      const act = (action: () => unknown) => {
        event.preventDefault();
        action();
      };
      if (ctrlKey && !altKey && !shiftKey && place) act(() => nav.visit(place));
      else if (ctrlKey && !altKey && !shiftKey && key.toLowerCase() === "b") act(fold);
      else if (altKey && !ctrlKey && !shiftKey && key === "ArrowLeft") act(nav.back);
      else if (key === "Escape" && !writing) act(nav.back);
      else if ((key === "/" && !writing) || (ctrlKey && key === "f")) {
        const search = document.querySelector<HTMLInputElement>("[data-search]");
        if (search) act(() => search.focus());
      }
    };
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3) return;
      event.preventDefault();
      if (!busy()) nav.back();
    };
    addEventListener("keydown", onKey);
    addEventListener("mouseup", onMouse);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mouseup", onMouse);
    };
  }, [nav, fold]);
}

function useTitle(route: Route): string {
  const { t } = useI18n();
  const name = useAppState((s) => (route.page === "game" ? s.games?.find((g) => g.id === route.id)?.name : undefined));
  if (route.page === "game") return name ?? "";
  return route.page === "ra" ? route.title : t(`nav.${route.page}`);
}

function Window() {
  const { t } = useI18n();
  const app = useApp();
  const nav = useNav();
  const { connection, ready, onboarded } = useAppState((s) => ({
    connection: s.connection, ready: s.ready, onboarded: s.settings?.onboarded ?? true,
  }));
  const { entries, move } = useStore(nav.history.store, (s) => s);
  const entry = entries.at(-1)!;
  const { route } = entry;
  const title = useTitle(route);
  const [again, setAgain] = useState(false);
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [folded, fold] = useFold();

  const openAccount = useCallback(() => nav.go({ page: "settings", section: "account" }), [nav]);
  const openProfile = useCallback(() => nav.visit("profile"), [nav]);
  const openAdd = useCallback(() => setAdding(true), []);
  useShortcuts(fold);

  // Dialogs belong to the page they were opened from.
  const last = useRef(entry.id);
  if (last.current !== entry.id) {
    last.current = entry.id;
    if (adding) setAdding(false);
    if (shown) setShown(null);
  }

  if (ready && (!onboarded || again) && connection.state === "up") {
    return (
      <Onboarding
        onDone={() => {
          setAgain(false);
          nav.history.reset({ page: "library" });
        }}
      />
    );
  }

  const away = !ready && connection.state !== "up";
  const banner = connection.state !== "up" && !away ? (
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
  ) : null;

  return (
    <ShowProvider value={setShown}>
      <div className="shell" data-folded={folded ? "" : undefined}>
        <Rail home={homeOf(entries)} exact={placeOf(route) !== null} folded={folded} onFold={fold} onGo={nav.visit} onProfile={openProfile} onAccount={openAccount} />
        <Page entry={entry} move={move} title={title} banner={banner}>
          {away ? <DaemonDown connection={connection} /> : null}
          {!away && route.page === "library" ? <Library onAdd={openAdd} onQuiver={() => nav.visit("integrations")} onAccount={openAccount} /> : null}
          {!away && route.page === "profile" ? <Profile onAccount={openAccount} /> : null}
          {!away && route.page === "integrations" ? <Integrations /> : null}
          {!away && route.page === "settings" ? (
            <Settings section={route.section} onSection={(section) => nav.replace({ page: "settings", section })} onOnboarding={() => setAgain(true)} />
          ) : null}
          {!away && route.page === "game" ? <Game id={route.id} onAccount={openAccount} /> : null}
          {!away && route.page === "ra" ? <RaGame gameId={route.game_id} title={route.title} /> : null}
        </Page>
        <AchievementDialog shown={shown} onShow={setShown} />
        <Dialog open={adding} onClose={() => setAdding(false)} title={t("add.title")} closeLabel={t("common.close")}>
          <div className="stack">
            <p className="muted">{t("manual.body")}</p>
            <ManualForm onAdded={() => setAdding(false)} />
          </div>
        </Dialog>
      </div>
    </ShowProvider>
  );
}
