import {
  Button, CHALLENGE_DETAILS, Icon, playCue, SegmentedControl, slip, Slider, Switch, Tabs, type ToastTheme,
} from "@unlockd/ui";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ChallengeSettings, OverlayPatch, OverlaySettings } from "../client/types";
import { ErrorNotice } from "../components/Notice";
import { PositionPicker, Preview, sampleToast, ThemePicker, type PreviewHandle } from "../components/notifications";
import { useI18n } from "../i18n";
import { glide, slide } from "../motion";
import { useKept } from "../nav";
import { useApp, useAppState, useTask } from "../state/context";

type Tab = "toast" | "challenges" | "sound";

const percent = (value: number) => `${Math.round(value * 100)} %`;

/**
 * The screen you are changing, and the options beside it: nothing you touch is ever out of sight
 * of what it does. The options can be put away to see it larger.
 */
export function Notifications({ overlay, titleId }: { overlay: OverlaySettings; titleId: string }) {
  const { t, lang } = useI18n();
  const app = useApp();
  const open = useAppState((s) => s.options);
  const [tab, setTab] = useKept<Tab>("options", "toast");
  const preview = useRef<PreviewHandle>(null);
  const main = useRef<HTMLDivElement>(null);
  const panel = useId();
  const change = (patch: OverlayPatch) => app.change({ overlay: patch });
  const about = tab === "challenges" ? "challenge" : "toast";
  const [sent, setSent] = useState(false);
  const real = useTask(async () => {
    await app.flush();
    if (about === "challenge") {
      await app.client.call("overlay.preview_challenge");
    } else {
      // The badge travels as a link, and the sample's is drawn here, so the daemon sends its own.
      const { title, description, points } = sampleToast(overlay.theme, lang, "");
      await app.client.call("overlay.preview", { title, description, points });
    }
    setSent(true);
  });
  useEffect(() => setSent(false), [about]);

  const toggle = () => {
    const parts = [...(main.current?.querySelectorAll<HTMLElement>("[data-glide]") ?? [])];
    glide(parts, () => flushSync(() => app.showOptions(!open)));
  };

  return (
    <div className="studio" data-open={open ? "" : undefined}>
      <div className="studio__main" ref={main}>
        <header className="studio__head">
          <h2 id={titleId}>{t("notifications.title")}</h2>
          <Button size="sm" data-glide className="studio__toggle" icon={<Icon name="rail" size={18} />} aria-expanded={open} aria-controls={open ? panel : undefined} onClick={toggle}>
            {open ? t("notifications.options.hide") : t("notifications.options.show")}
          </Button>
        </header>
        <div data-glide><Preview ref={preview} overlay={overlay} challenges /></div>
        <div className="studio__under" data-glide>
          <Button size="sm" onClick={() => (about === "challenge" ? preview.current?.retry() : preview.current?.replay())}>{t("notifications.replay")}</Button>
          <Button size="sm" variant="quiet" disabled={!overlay.enabled || (about === "challenge" && !overlay.challenges.enabled)} busy={real.busy} onClick={() => void real.run()}>{t("notifications.real")}</Button>
          <span className="muted" role="status">{sent && !real.busy ? t("notifications.real.done") : ""}</span>
        </div>
        {real.error ? <ErrorNotice error={real.error} /> : null}
        <div className="studio__master" data-glide>
          <Switch
            label={t("notifications.enabled")}
            description={t("notifications.enabled.note")}
            checked={overlay.enabled}
            onCheckedChange={(enabled) => change({ enabled })}
          />
        </div>
      </div>
      <Drawer open={open} id={panel} label={t("notifications.options")}>
        <Tabs<Tab>
          label={t("notifications.options")}
          value={tab}
          onValueChange={setTab}
          tabs={[
            { value: "toast", label: t("notifications.tab.toast") },
            { value: "challenges", label: t("notifications.tab.challenges") },
            { value: "sound", label: t("notifications.tab.sound") },
          ]}
        >
          {tab === "toast" ? <ToastOptions overlay={overlay} change={change} /> : null}
          {tab === "challenges" ? (
            <ChallengeOptions own={overlay.challenges} theme={overlay.theme} change={(challenges) => change({ challenges })} />
          ) : null}
          {tab === "sound" ? <SoundOptions overlay={overlay} change={change} /> : null}
        </Tabs>
      </Drawer>
    </div>
  );
}

/** Lives at the right edge: it comes from there and goes back to it, over a page already in its new place. */
function Drawer({ open, id, label, children }: { open: boolean; id: string; label: string; children: ReactNode }) {
  const [present, setPresent] = useState(open);
  const element = useRef<HTMLElement>(null);
  const was = useRef(open);
  if (open && !present) setPresent(true);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    if (open) slide(element.current, "in");
    else slide(element.current, "out", () => setPresent(false));
  }, [open]);
  if (!present) return null;
  return (
    <aside ref={element} id={id} className="drawer" aria-label={label} data-leaving={open ? undefined : ""} inert={!open}>
      {children}
    </aside>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="drawer__group"><h3>{title}</h3>{children}</div>;
}

function ToastOptions({ overlay, change }: { overlay: OverlaySettings; change: (patch: OverlayPatch) => void }) {
  const { t } = useI18n();
  return (
    <div className="drawer__groups">
      <Group title={t("notifications.theme")}>
        <ThemePicker compact value={overlay.theme} onValueChange={(theme) => change({ theme })} />
      </Group>
      <Group title={t("notifications.position")}>
        <PositionPicker value={overlay.position} onValueChange={(position) => change({ position })} />
      </Group>
      <div className="drawer__group">
        <Look value={overlay} onValueChange={change} />
        <Slider
          label={t("notifications.duration")}
          min={2000}
          max={10_000}
          step={500}
          value={overlay.duration_ms}
          format={(ms) => t("notifications.seconds", { n: ms / 1000 })}
          onValueChange={(duration_ms) => change({ duration_ms })}
        />
      </div>
    </div>
  );
}

/** Background and size, which a notification and a challenge both have. */
function Look({ value, onValueChange }: {
  value: { opacity: number; scale: number };
  onValueChange: (change: { opacity: number } | { scale: number }) => void;
}) {
  const { t } = useI18n();
  const note = useId();
  return (
    <>
      <div>
        <Slider label={t("notifications.opacity")} min={0.3} max={1} step={0.05} value={value.opacity} format={percent} onValueChange={(opacity) => onValueChange({ opacity })} aria-describedby={note} />
        <p className="field__hint" id={note}>{t("notifications.opacity.note")}</p>
      </div>
      <Slider label={t("notifications.scale")} min={0.75} max={1.5} step={0.05} value={value.scale} format={percent} onValueChange={(scale) => onValueChange({ scale })} />
    </>
  );
}

function ChallengeOptions({ own, theme, change }: {
  own: ChallengeSettings;
  /** The notification's. */
  theme: ToastTheme;
  change: (patch: Partial<ChallengeSettings>) => void;
}) {
  const { t } = useI18n();
  const more = useRef<HTMLDivElement>(null);
  const followed = useRef(own.theme === null);
  useLayoutEffect(() => {
    if (followed.current && own.theme !== null) slip(more.current, "in", "top");
    followed.current = own.theme === null;
  }, [own.theme]);
  return (
    <div className="drawer__groups">
      <Switch label={t("challenges.enabled")} description={t("challenges.enabled.note")} checked={own.enabled} onCheckedChange={(enabled) => change({ enabled })} />
      <fieldset className="drawer__groups drawer__rest" disabled={!own.enabled}>
        <Group title={t("challenges.detail")}>
          <SegmentedControl
            className="drawer__wide"
            label={t("challenges.detail")}
            size="sm"
            value={own.detail}
            onValueChange={(detail) => change({ detail })}
            options={CHALLENGE_DETAILS.map((value) => ({ value, label: t(`challenges.detail.${value}`), disabled: !own.enabled }))}
          />
        </Group>
        <Group title={t("notifications.position")}>
          <PositionPicker value={own.position} onValueChange={(position) => change({ position })} />
        </Group>
        <div className="drawer__group">
          <Switch
            label={t("challenges.follow")}
            checked={own.theme === null}
            onCheckedChange={(follow) => change({ theme: follow ? null : theme })}
          />
          {own.theme === null ? null : (
            <div ref={more}><ThemePicker compact challenge={own} value={own.theme} onValueChange={(next) => change({ theme: next })} /></div>
          )}
        </div>
        <div className="drawer__group"><Look value={own} onValueChange={change} /></div>
      </fieldset>
    </div>
  );
}

function SoundOptions({ overlay, change }: { overlay: OverlaySettings; change: (patch: OverlayPatch) => void }) {
  const { t } = useI18n();
  const able = useAppState((s) => s.canDuck);
  const silence = useRef(() => {});
  useEffect(() => () => silence.current(), []);
  const listen = () => {
    silence.current();
    silence.current = playCue(overlay.theme, overlay.volume);
  };
  return (
    <div className="drawer__groups">
      <Switch label={t("notifications.sound")} description={t("notifications.sound.note")} checked={overlay.sound} onCheckedChange={(sound) => change({ sound })} />
      <div className="drawer__group">
        <Slider
          label={t("notifications.volume")}
          min={0}
          max={1}
          step={0.05}
          value={overlay.volume}
          format={percent}
          disabled={!overlay.sound}
          onValueChange={(volume) => change({ volume })}
          // When you let go of it, not at every step.
          onPointerUp={listen}
          onKeyUp={(event) => event.key.startsWith("Arrow") && listen()}
        />
        <div><Button size="sm" icon={<Icon name="sound" size={18} />} disabled={!overlay.sound} onClick={listen}>{t("notifications.listen")}</Button></div>
      </div>
      <Switch
        label={t("notifications.duck")}
        description={able ? t("notifications.duck.note") : t("notifications.duck.unsupported")}
        checked={overlay.duck && able}
        disabled={!overlay.sound || !able}
        onCheckedChange={(duck) => change({ duck })}
      />
    </div>
  );
}
