import { Badge, Button, SegmentedControl, Slider, Switch } from "@unlockd/ui";
import { useEffect, useRef, useState } from "react";
import type { ApiError } from "../client/client";
import type { Settings as Values } from "../client/types";
import { External } from "../components/External";
import { LoginForm } from "../components/LoginForm";
import { PositionPicker, Preview, sampleToast, ThemePicker, type PreviewHandle } from "../components/notifications";
import { ErrorNotice } from "../components/Notice";
import { WebKeyForm } from "../components/WebKeyForm";
import { QuiverPicker, useQuiver } from "../components/QuiverPicker";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import { useFade } from "../nav";
import { SECTIONS, type Section } from "../routes";
import { useApp, useAppState, useTask } from "../state/context";

export function Settings({ section, onSection, onOnboarding }: {
  section: Section;
  onSection: (section: Section) => void;
  onOnboarding: () => void;
}) {
  const { t } = useI18n();
  const app = useApp();
  const settings = useAppState((s) => s.settings);
  const [error, setError] = useState<ApiError | null>(null);
  const body = useFade<HTMLElement>(section);
  useEffect(() => {
    app.onSettingsError = setError;
    return () => {
      app.onSettingsError = null;
      void app.flush();
    };
  }, [app]);
  if (!settings) return null;
  return (
    <div className="settings">
      <div className="settings__side">
        <h1 className="u-visually-hidden" tabIndex={-1}>{t("settings.title")}</h1>
        <nav aria-label={t("settings.sections")}>
          <ul className="settings__nav">
            {SECTIONS.map((id) => (
              <li key={id}>
                <button type="button" aria-current={id === section ? "true" : undefined} onClick={() => onSection(id)}>{t(`${id}.title`)}</button>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <section ref={body} className="settings__body" aria-labelledby="section-title">
        <h2 id="section-title">{t(`${section}.title`)}</h2>
        {error ? <ErrorNotice error={error} title={t("settings.notSaved")} /> : null}
        {section === "account" ? <Account /> : null}
        {section === "integrations" ? <Quiver settings={settings} /> : null}
        {section === "appearance" ? <Appearance settings={settings} /> : null}
        {section === "notifications" ? <Notifications settings={settings} /> : null}
        {section === "language" ? <Language settings={settings} /> : null}
        {section === "general" ? <General onOnboarding={onOnboarding} /> : null}
        {section === "about" ? <About /> : null}
      </section>
    </div>
  );
}

function Account() {
  const { t, number } = useI18n();
  const app = useApp();
  const account = useAppState((s) => s.account);
  const logout = useTask(app.logout);
  if (!account) {
    return (
      <div className="stack narrow">
        <p className="muted">{t("account.login.body")}</p>
        <LoginForm />
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="me">
        <Badge src={account.avatar_url} size={96} loading="eager" />
        <div>
          <p className="me__name">{account.display_name}</p>
          <dl className="me__points">
            <div><dd className="u-count gold">{number(account.softcore_points)}</dd><dt>{t("account.casual")}</dt></div>
            <div><dd className="u-count">{number(account.points)}</dd><dt>{t("account.hardcore")}</dt></div>
          </dl>
          <External href={LINKS.user(account.username)}>{t("account.profile")}</External>
        </div>
      </div>
      <p className="muted narrow">{t("account.casual.note")}</p>
      <WebKey stored={account.web_api} />
      <div className="line">
        <p className="muted">{t("account.logout.note")}</p>
        <Button size="sm" busy={logout.busy} onClick={() => void logout.run()}>{t("account.logout")}</Button>
      </div>
      {logout.error ? <ErrorNotice error={logout.error} /> : null}
    </div>
  );
}

function WebKey({ stored }: { stored: boolean }) {
  const { t } = useI18n();
  const app = useApp();
  const [changing, setChanging] = useState(false);
  const remove = useTask(() => app.setWebKey(null));
  return (
    <section className="webkey" aria-labelledby="webkey-title">
      <h3 id="webkey-title">{t("webkey.title")}</h3>
      {stored && !changing ? (
        <>
          <div className="line">
            <p className="muted narrow" role="status">{t("webkey.stored")}</p>
            <div className="webkey__actions">
              <Button size="sm" onClick={() => setChanging(true)}>{t("common.change")}</Button>
              <Button size="sm" variant="danger" busy={remove.busy} onClick={() => void remove.run()}>{t("webkey.remove")}</Button>
            </div>
          </div>
          {remove.error ? <ErrorNotice error={remove.error} /> : null}
        </>
      ) : (
        <>
          <p className="muted narrow">{t("webkey.body")}</p>
          <p className="muted narrow">{t("webkey.where")}</p>
          <WebKeyForm onDone={() => setChanging(false)} {...(stored ? { onCancel: () => setChanging(false) } : {})} />
        </>
      )}
    </section>
  );
}

function Quiver({ settings }: { settings: Values }) {
  const { t } = useI18n();
  const app = useApp();
  const quiver = useQuiver();
  return (
    <div className="stack">
      <p className="muted narrow">{t("quiver.body")}</p>
      <Switch
        label={t("quiver.sync")}
        description={t("quiver.sync.note")}
        checked={settings.quiver.auto_sync}
        onCheckedChange={(auto_sync) => app.change({ quiver: { auto_sync } })}
      />
      <QuiverPicker quiver={quiver} />
      {quiver.scan?.found ? <div><Button size="sm" onClick={quiver.choose}>{t("quiver.choose")}</Button></div> : null}
    </div>
  );
}

function Appearance({ settings }: { settings: Values }) {
  const { t } = useI18n();
  const app = useApp();
  return (
    <div className="stack">
      <div className="looks" role="radiogroup" aria-label={t("appearance.title")}>
        {(["graphite", "bone", "system"] as const).map((look) => (
          <label key={look} className="looks__item">
            <input type="radio" name="look" value={look} checked={settings.appearance === look} onChange={() => app.change({ appearance: look })} />
            <span className="looks__pair" aria-hidden="true">
              {(look === "system" ? (["graphite", "bone"] as const) : [look]).map((tone) => (
                <span key={tone} className="looks__window" data-appearance={tone}>
                  <i /><b /><b /><b />
                </span>
              ))}
            </span>
            <span className="looks__name">{t(`appearance.${look}`)}</span>
          </label>
        ))}
      </div>
      <p className="muted narrow">{t("appearance.note")}</p>
    </div>
  );
}

function Notifications({ settings: { overlay } }: { settings: Values }) {
  const { t, lang } = useI18n();
  const app = useApp();
  const preview = useRef<PreviewHandle>(null);
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  const change = (patch: Partial<Values["overlay"]>) => app.change({ overlay: patch });
  const real = useTask(async () => {
    await app.flush();
    // The badge travels as a link, and the sample's is drawn here, so the daemon sends its own.
    const { title, description, points } = sampleToast(overlay.theme, lang, "");
    await app.client.call("overlay.preview", { title, description, points });
    setSent(true);
  });
  const [sent, setSent] = useState(false);
  return (
    <div className="stack notifications">
      <Switch
        label={t("notifications.enabled")}
        description={t("notifications.enabled.note")}
        checked={overlay.enabled}
        onCheckedChange={(enabled) => change({ enabled })}
      />
      <div className="notifications__stage">
        <Preview ref={preview} overlay={overlay} />
        <div className="notifications__under">
          <Button size="sm" onClick={() => preview.current?.replay()}>{t("notifications.replay")}</Button>
          <Button size="sm" variant="quiet" disabled={!overlay.enabled} busy={real.busy} onClick={() => void real.run()}>{t("notifications.real")}</Button>
          <span className="muted" role="status">{sent && !real.busy ? t("notifications.real.done") : ""}</span>
        </div>
        {real.error ? <ErrorNotice error={real.error} /> : null}
      </div>
      <h3>{t("notifications.theme")}</h3>
      <ThemePicker value={overlay.theme} onValueChange={(theme) => change({ theme })} />
      <div className="notifications__tune">
        <div className="stack stack--tight">
          <h3>{t("notifications.position")}</h3>
          <PositionPicker value={overlay.position} onValueChange={(position) => change({ position })} />
        </div>
        <div className="stack">
          <div>
            <Slider label={t("notifications.opacity")} min={0.3} max={1} step={0.05} value={overlay.opacity} format={percent} onValueChange={(opacity) => change({ opacity })} aria-describedby="opacity-note" />
            <p className="field__hint" id="opacity-note">{t("notifications.opacity.note")}</p>
          </div>
          <Slider label={t("notifications.scale")} min={0.75} max={1.5} step={0.05} value={overlay.scale} format={percent} onValueChange={(scale) => change({ scale })} />
          <Slider
            label={t("notifications.duration")}
            min={2000}
            max={10_000}
            step={500}
            value={overlay.duration_ms}
            format={(ms) => t("notifications.seconds", { n: ms / 1000 })}
            onValueChange={(duration_ms) => change({ duration_ms })}
          />
          <Switch label={t("notifications.sound")} description={t("notifications.sound.note")} checked={overlay.sound} onCheckedChange={(sound) => change({ sound })} />
        </div>
      </div>
    </div>
  );
}

function Language({ settings }: { settings: Values }) {
  const { t } = useI18n();
  const app = useApp();
  return (
    <div className="stack">
      <div>
        <SegmentedControl
          label={t("language.title")}
          value={settings.language}
          onValueChange={(language) => app.change({ language })}
          options={[{ value: "system", label: t("language.system") }, { value: "en", label: "English" }, { value: "es", label: "Español" }]}
        />
      </div>
      <p className="muted narrow">{t("language.note")}</p>
    </div>
  );
}

function General({ onOnboarding }: { onOnboarding: () => void }) {
  const { t } = useI18n();
  const app = useApp();
  const autostart = useAppState((s) => s.autostart);
  const load = useTask(app.loadAutostart);
  const save = useTask(app.setAutostart);
  const { run } = load;
  useEffect(() => void run(), []);
  const error = save.error ?? load.error;
  return (
    <div className="stack">
      <Switch
        label={t("general.autostart")}
        description={autostart && !autostart.supported ? t("general.autostart.unsupported") : t("general.autostart.note")}
        checked={autostart?.enabled ?? false}
        disabled={!autostart?.supported || save.busy}
        onCheckedChange={(enabled) => void save.run(enabled)}
      />
      {error ? <ErrorNotice error={error} /> : null}
      <div className="line">
        <div>
          <p className="line__title">{t("general.onboarding")}</p>
          <p className="muted">{t("general.onboarding.note")}</p>
        </div>
        <Button size="sm" onClick={onOnboarding}>{t("general.onboarding.open")}</Button>
      </div>
    </div>
  );
}

const LIBRARIES = [
  ["rcheevos", "MIT", "about.licence.rcheevos"],
  ["Tauri", "MIT / Apache 2.0", "about.licence.tauri"],
  ["React", "MIT", "about.licence.react"],
  ["GSAP", "GSAP Standard License", "about.licence.gsap"],
  ["Archivo, Departure Mono", "SIL OFL 1.1", "about.licence.fonts"],
] as const;

function About() {
  const { t } = useI18n();
  const version = useAppState((s) => s.version);
  return (
    <div className="stack narrow">
      <p className="about__version">{t("about.version", { version })}</p>
      <p>{t("about.alpha")}</p>
      <p>{t("about.affiliation")}</p>
      <p className="about__links">
        <External href={LINKS.project}>{t("about.source")}</External>
        <External href={LINKS.issues}>{t("about.issues")}</External>
      </p>
      <h3>{t("about.licences")}</h3>
      <p>{t("about.licence.self")}</p>
      <dl className="licences">
        {LIBRARIES.map(([name, licence, use]) => (
          <div key={name}><dt>{name}</dt><dd>{t(use)}</dd><dd className="muted">{licence}</dd></div>
        ))}
      </dl>
    </div>
  );
}
