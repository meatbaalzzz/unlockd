import {
  CORNERS, GameScene, getBadge, parseCorner, THEME_INFO, toDataUri, TOAST_THEMES, UnlockToast,
  type BadgeId, type Corner, type Toast, type ToastTheme, type UnlockToastHandle,
} from "@unlockd/ui";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import type { OverlaySettings } from "../client/types";
import { useI18n, type Lang } from "../i18n";

const SAMPLE: Record<ToastTheme, BadgeId> = {
  unlockd: "last-heart", trophy: "split-clock", super16: "channel-three", dmg: "gone-fishing", cart64: "warp", arcade: "diving-helmet",
};

export function sampleToast(theme: ToastTheme, lang: Lang, game: string): Toast {
  const badge = getBadge(SAMPLE[theme]);
  return { kind: "achievement", ...badge[lang], points: badge.points, badge_url: toDataUri(badge), game };
}

/** The screen being imitated. Smaller than a real one, or the toast would be too small to judge. */
const SCREEN = 900;

export interface PreviewHandle {
  /** Enter, hold and exit with the real timing, then settle again. */
  replay(): void;
}

/** A mock screen with the notification resting on it, as it will look over a game. */
export function Preview({ overlay, ref }: { overlay: OverlaySettings; ref?: Ref<PreviewHandle> }) {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const toast = useRef<UnlockToastHandle>(null);
  const [share, setShare] = useState(0);
  const [run, setRun] = useState(0);
  const [once, setOnce] = useState(false);
  const { edge, align } = parseCorner(overlay.position);
  const sample = useMemo(() => sampleToast(overlay.theme, lang, t("notifications.sample.game")), [overlay.theme, lang, t]);
  const touched = useRef(false);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setShare(element.clientWidth / SCREEN);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handle = {
      replay() {
        touched.current = true;
        setOnce(true);
        setRun((n) => n + 1);
      },
    };
    if (typeof ref === "function") ref(handle);
    else if (ref) ref.current = handle;
  }, [ref]);

  // A sound without a gesture behind it would be an ambush.
  const first = useRef(`${overlay.theme}${overlay.position}`);
  if (first.current !== `${overlay.theme}${overlay.position}`) touched.current = true;

  return (
    <div className="preview" ref={box} role="img" aria-label={`${t("notifications.preview")}: ${THEME_INFO[overlay.theme].label}, ${t(`notifications.position.${overlay.position}`)}`}>
      <GameScene scene="dusk" />
      <div className="preview__screen" style={{ width: SCREEN, transform: `scale(${share})` }}>
        <div className="ut-stage" data-edge={edge} data-align={align} data-off={overlay.enabled ? undefined : ""}>
          <UnlockToast
            key={`${overlay.position}-${run}`}
            ref={toast}
            theme={overlay.theme}
            toast={sample}
            opacity={overlay.opacity}
            scale={overlay.scale}
            durationMs={overlay.duration_ms}
            sound={overlay.sound && touched.current}
            lang={lang}
            edge={edge}
            align={align}
            play
            stay={!once}
            decorative
            onDone={() => {
              if (!once) return;
              setOnce(false);
              touched.current = false;
              setRun((n) => n + 1);
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function ThemePicker({ value, onValueChange }: { value: ToastTheme; onValueChange: (theme: ToastTheme) => void }) {
  const { t, lang } = useI18n();
  const name = useId();
  return (
    <div className="themes" role="radiogroup" aria-label={t("notifications.theme")}>
      {TOAST_THEMES.map((theme, i) => (
        <label key={theme} className="themes__item">
          <input type="radio" name={name} value={theme} checked={theme === value} onChange={() => onValueChange(theme)} aria-describedby={`${name}-${theme}`} aria-label={THEME_INFO[theme].label} />
          <span className="themes__scene" aria-hidden="true">
            <GameScene scene={i % 3 === 1 ? "noon" : "dusk"} />
            <UnlockToast theme={theme} toast={sampleToast(theme, lang, "")} scale={0.43} lang={lang} decorative />
          </span>
          <span className="themes__name" aria-hidden="true">{THEME_INFO[theme].label}</span>
          <span className="themes__note" id={`${name}-${theme}`}>{THEME_INFO[theme].note[lang]}</span>
        </label>
      ))}
    </div>
  );
}

export function PositionPicker({ value, onValueChange }: { value: Corner; onValueChange: (corner: Corner) => void }) {
  const { t } = useI18n();
  const name = useId();
  return (
    <div className="corners">
      <div className="corners__screen" role="radiogroup" aria-label={t("notifications.position")}>
        {CORNERS.map((corner) => {
          const label = t(`notifications.position.${corner}`);
          return (
            <label key={corner} className="corners__item" title={label}>
              <input type="radio" name={name} value={corner} checked={corner === value} onChange={() => onValueChange(corner)} aria-label={label} />
              <span aria-hidden="true" />
            </label>
          );
        })}
      </div>
      <span className="corners__name" aria-hidden="true">{t(`notifications.position.${value}`)}</span>
    </div>
  );
}
