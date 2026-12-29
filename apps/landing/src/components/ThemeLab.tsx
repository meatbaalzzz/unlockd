import {
  BADGES, BadgeUnlock, Button, CORNERS, GameScene, getBadge, Slider, Switch, THEME_INFO, toDataUri,
  TOAST_THEMES, ToastStage, UnlockToast,
  type BadgeData, type BadgeUnlockHandle, type Corner, type Toast, type ToastStageHandle, type ToastTheme,
} from "@unlockd/ui";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Lang } from "../config";
import type { Copy } from "../i18n";

interface Props { lang: Lang; copy: Copy["themes"] }

const toToast = (badge: BadgeData, lang: Lang, kind: Toast["kind"] = "achievement"): Toast => ({
  kind, ...badge[lang], points: kind === "mastery" ? null : badge.points, badge_url: toDataUri(badge), game: null,
});

const FIRST = getBadge("starter-sword");
const WALL = BADGES.filter((badge) => badge.id !== "nothing-left");

export default function ThemeLab({ lang, copy }: Props) {
  const stage = useRef<ToastStageHandle>(null);
  const screen = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<ToastTheme>("unlockd");
  const [corner, setCorner] = useState<Corner>("top-right");
  const [opacity, setOpacity] = useState(0.92);
  const [sound, setSound] = useState(false);
  const [badge, setBadge] = useState<BadgeData>(FIRST);
  const [live, setLive] = useState(false);
  const [showing, setShowing] = useState(false);
  const [narrow, setNarrow] = useState(false);
  // Bumped to show the current choice once the stage has the new settings.
  const [shots, setShots] = useState(0);

  const seen = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (shots === 0) return;
    stage.current?.clear();
    stage.current?.push(toToast(badge, lang));
  }, [shots]);

  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const watch = new ResizeObserver(() => setNarrow(element.clientWidth < 520));
    watch.observe(element);
    // Shows itself once when it scrolls into view, so the screen is never just a landscape.
    const sight = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) show();
    }, { threshold: 0.6 });
    seen.current = sight;
    sight.observe(element);
    return () => { watch.disconnect(); sight.disconnect(); };
  }, []);

  const show = () => { seen.current?.disconnect(); setLive(true); setShots((n) => n + 1); };
  /** Someone asked for a toast from further down the page: bring the screen back if it is cut off. */
  const showFromAfar = () => {
    const area = screen.current?.getBoundingClientRect();
    if (area && (area.top < 0 || area.bottom > innerHeight)) {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      screen.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    }
    show();
  };
  const pickTheme = (next: ToastTheme) => { setTheme(next); show(); };
  const pickCorner = (next: Corner) => { setCorner(next); showFromAfar(); };
  const scale = narrow ? 0.75 : 1;

  return (
    <div className="lab">
      <div className="lab__screen" ref={screen}>
        <GameScene scene={theme === "trophy" || theme === "dmg" || theme === "cart64" ? "noon" : "dusk"} />
        <ToastStage
          ref={stage}
          theme={theme}
          position={corner}
          opacity={opacity}
          scale={scale}
          margin={narrow ? 12 : 28}
          sound={sound}
          durationMs={12000}
          lang={lang}
          onActiveChange={setShowing}
        />
        {live ? null : (
          <div className="lab__still"><UnlockToast theme="unlockd" toast={toToast(FIRST, lang)} scale={scale} lang={lang} decorative /></div>
        )}
      </div>

      <div className="lab__themes" role="radiogroup" aria-labelledby="lab-theme">
        <span className="lab__legend" id="lab-theme">{copy.theme}</span>
        {TOAST_THEMES.map((id) => (
          <label key={id} className="lab__theme" data-theme-id={id}>
            <input type="radio" name="theme" value={id} checked={id === theme} onChange={() => pickTheme(id)} onClick={() => { if (id === theme) show(); }} />
            <span className="lab__face">
              <span className="lab__name">{THEME_INFO[id].label}</span>
              <span className="lab__note">{THEME_INFO[id].note[lang]}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="lab__controls js-only">
        <fieldset className="lab__corners">
          <legend>{copy.position}</legend>
          <span className="lab__mini">
            {CORNERS.map((id) => (
              <label key={id} title={copy.corners[id]}>
                <input type="radio" name="corner" value={id} checked={id === corner} onChange={() => pickCorner(id)} />
                <span aria-hidden="true" />
                <span className="u-visually-hidden">{copy.corners[id]}</span>
              </label>
            ))}
          </span>
        </fieldset>
        <Slider
          label={copy.opacity}
          min={30}
          max={100}
          step={5}
          value={Math.round(opacity * 100)}
          format={(value) => `${value} %`}
          onValueChange={(value) => {
            setOpacity(value / 100);
            if (!showing) show();
          }}
        />
        <Switch
          label={copy.sound}
          description={copy.soundNote}
          checked={sound}
          onCheckedChange={(on) => { setSound(on); if (on) show(); }}
        />
        <Button variant="primary" size="lg" onClick={showFromAfar}>{copy.fire}</Button>
      </div>

      <BadgeWall
        lang={lang}
        copy={copy}
        onEarn={(next, all) => {
          setBadge(next);
          showFromAfar();
          // The last one gives way to the trophy instead of making it queue.
          if (all) setTimeout(() => { stage.current?.clear(); stage.current?.push(toToast(getBadge("nothing-left"), lang, "mastery")); }, 1600);
        }}
      />
    </div>
  );
}

function BadgeWall({ lang, copy, onEarn }: Props & { onEarn: (badge: BadgeData, all: boolean) => void }) {
  const grid = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<string, BadgeUnlockHandle | null>());
  const [earned, setEarned] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState(0);
  const total = WALL.length + 1;

  const earn = (badge: BadgeData) => {
    const next = new Set(earned).add(badge.id);
    const all = !earned.has(badge.id) && next.size === WALL.length;
    if (!earned.has(badge.id)) void handles.current.get(badge.id)?.play();
    if (all) next.add("nothing-left");
    setEarned(next);
    onEarn(badge, all);
  };

  const move = (event: KeyboardEvent) => {
    const buttons = [...(grid.current?.querySelectorAll("button") ?? [])];
    const top = buttons[0]?.offsetTop;
    const columns = Math.max(1, buttons.filter((button) => button.offsetTop === top).length);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    const to = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : step === undefined ? -1 : at + step;
    if (to < 0 || to >= buttons.length) return;
    event.preventDefault();
    setAt(to);
    buttons[to]?.focus();
  };

  const last = getBadge("nothing-left");
  return (
    <div className="wall js-only">
      <div className="wall__head">
        <h3>{copy.wallTitle}</h3>
        <p>{copy.wall}</p>
      </div>
      <div className="wall__grid" role="group" aria-label={copy.wallLabel} ref={grid} onKeyDown={move}>
        {WALL.map((badge, i) => (
          <button
            key={badge.id}
            type="button"
            tabIndex={i === at ? 0 : -1}
            aria-label={badge[lang].title}
            aria-pressed={earned.has(badge.id)}
            title={badge[lang].title}
            onFocus={() => setAt(i)}
            onClick={() => earn(badge)}
          >
            <BadgeUnlock
              ref={(handle) => { handles.current.set(badge.id, handle); }}
              art={badge}
              size="100%"
              unlocked={earned.has(badge.id)}
            />
          </button>
        ))}
        <span className="wall__last" title={last[lang].title}>
          <BadgeUnlock art={last} size="100%" unlocked={earned.has("nothing-left")} play={earned.has("nothing-left")} />
        </span>
        <span className="wall__count u-count" aria-hidden="true">{earned.size}/{total}</span>
      </div>
    </div>
  );
}
