import {
  ChallengeTray, CORNERS, GameScene, getBadge, parseCorner, THEME_INFO, toDataUri, TOAST_THEMES, UnlockToast,
  type BadgeId, type Challenge, type Corner, type Toast, type ToastTheme, type UnlockToastHandle,
} from "@unlockd/ui";
import { gsap } from "gsap";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import type { ChallengeSettings, OverlaySettings } from "../client/types";
import { useI18n, type Lang } from "../i18n";
import { lessMotion } from "../motion";

const SAMPLE: Record<ToastTheme, BadgeId> = {
  unlockd: "last-heart", trophy: "split-clock", super16: "channel-three", dmg: "gone-fishing", cart64: "warp", arcade: "diving-helmet",
};

export function sampleToast(theme: ToastTheme, lang: Lang, game: string): Toast {
  const badge = getBadge(SAMPLE[theme]);
  return { kind: "achievement", ...badge[lang], points: badge.points, badge_url: toDataUri(badge), game };
}

const CHALLENGE = getBadge("split-clock");

export function sampleChallenge(lang: Lang, t: ReturnType<typeof useI18n>["t"]): Challenge {
  return {
    id: 1, title: CHALLENGE[lang].title, description: t("challenges.sample"), badge_url: toDataUri(CHALLENGE),
  };
}

/** The screen being imitated. Smaller than a real one, or the toast would be too small to judge. */
const SCREEN = 800;
/** For a window with room for a larger one. */
const WIDE = { from: 1600, screen: 1120 };
/** Between a notification and the challenges that make room for it, as in the overlay. */
const GAP = 12;

export interface PreviewHandle {
  /** Enter, hold and exit with the real timing, then settle again. */
  replay(): void;
  /** The challenge ends and starts again. */
  retry(): void;
}

/** A mock screen with the notification resting on it, as it will look over a game. */
export function Preview({ overlay, challenges = false, ref }: {
  overlay: OverlaySettings;
  /** Show one in progress too. */
  challenges?: boolean;
  ref?: Ref<PreviewHandle>;
}) {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const toast = useRef<UnlockToastHandle>(null);
  const [width, setWidth] = useState(0);
  // About the window and not about the box, which changes size when the options are put away.
  const screen = innerWidth >= WIDE.from ? WIDE.screen : SCREEN;
  const [run, setRun] = useState(0);
  const [once, setOnce] = useState(false);
  const [attempt, setTry] = useState(0);
  const { edge, align } = parseCorner(overlay.position);
  const sample = useMemo(() => sampleToast(overlay.theme, lang, t("notifications.sample.game")), [overlay.theme, lang, t]);
  const touched = useRef(false);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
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
      retry: () => setTry((n) => n + 1),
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
      <div className="preview__screen" style={{ width: screen, transform: `scale(${width / screen})` }}>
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
            volume={overlay.volume}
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
        {challenges ? <SampleTray overlay={overlay} attempt={attempt} /> : null}
      </div>
    </div>
  );
}

/** One challenge in progress, which makes room for the notification when they share a corner. */
function SampleTray({ overlay, attempt }: { overlay: OverlaySettings; attempt: number }) {
  const { t, lang } = useI18n();
  const own = overlay.challenges;
  const { edge, align } = parseCorner(own.position);
  const place = useRef<HTMLDivElement>(null);
  const sample = useMemo(() => [sampleChallenge(lang, t)], [lang, t]);
  const shared = overlay.enabled && own.position === overlay.position;
  const entered = useRef(own.position);

  useLayoutEffect(() => {
    const toast = place.current?.parentElement?.querySelector<HTMLElement>(".ut-stage > .ut");
    const aside = shared && toast ? toast.offsetHeight * overlay.scale + GAP : 0;
    const y = edge === "top" ? aside : -aside;
    // In a new corner it comes in where it belongs.
    const moved = entered.current === own.position;
    entered.current = own.position;
    if (moved && !lessMotion()) gsap.to(place.current, { y, duration: 0.28, ease: "power3.out", overwrite: true });
    else gsap.set(place.current, { y, overwrite: true });
  }, [shared, overlay.theme, overlay.scale, own.position, edge, lang]);

  return (
    <div className="preview__tray" data-edge={edge} data-align={align}>
      <div ref={place}>
        <ChallengeTray
          key={`${own.position} ${own.theme} ${own.detail} ${attempt}`}
          challenges={overlay.enabled && own.enabled ? sample : []}
          theme={own.theme ?? overlay.theme}
          detail={own.detail}
          opacity={own.opacity}
          scale={own.scale}
          lang={lang}
          edge={edge}
          align={align}
        />
      </div>
    </div>
  );
}

/** The six styles. With `challenge`, as they look on one in progress. */
export function ThemePicker({ value, onValueChange, compact = false, challenge = null }: {
  value: ToastTheme;
  onValueChange: (theme: ToastTheme) => void;
  /** Two columns of small ones, for a panel. */
  compact?: boolean;
  challenge?: ChallengeSettings | null;
}) {
  const { t, lang } = useI18n();
  const name = useId();
  return (
    <div className="themes" data-compact={compact ? "" : undefined} role="radiogroup" aria-label={t("notifications.theme")}>
      {TOAST_THEMES.map((theme, i) => (
        <label key={theme} className="themes__item">
          <input type="radio" name={name} value={theme} checked={theme === value} onChange={() => onValueChange(theme)} aria-describedby={`${name}-${theme}`} aria-label={THEME_INFO[theme].label} />
          <span className="themes__scene" aria-hidden="true">
            <GameScene scene={i % 3 === 1 ? "noon" : "dusk"} />
            {challenge
              ? <ChallengeTray theme={theme} challenges={[sampleChallenge(lang, t)]} detail={challenge.detail === "badge" ? "badge" : "title"} scale={0.46} lang={lang} still />
              : <UnlockToast theme={theme} toast={sampleToast(theme, lang, "")} scale={compact ? 0.31 : 0.43} lang={lang} decorative />}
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
