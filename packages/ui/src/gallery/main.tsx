import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Badge, BADGES, BadgeUnlock, Button, CHALLENGE_DETAILS, ChallengeTray, CORNERS, Dialog, GameScene, getBadge, Icon, IconButton, ICONS, Led, LogoMark,
  Progress, SegmentedControl, setMotionPreference, Slider, Switch, TextField, THEME_INFO, TOAST_THEMES,
  toDataUri, ToastStage, travel, UnlockToast, Wordmark,
  type BadgeUnlockHandle, type ChallengeDetail, type Corner, type Lang, type MotionPreference, type SceneName, type ToastStageHandle,
  type ToastTheme, type UnlockToastHandle,
} from "../index";
import "../styles/index.css";
import "./gallery.css";
import { Completion, Motion, Rarity } from "./experience";
import { SAMPLES, sampleToast, type Sample } from "./samples";

/** `?appearance=bone`, and `?shot=` below, are for screenshots. */
const query = new URLSearchParams(location.search);

type Appearance = "graphite" | "bone";

const options = <const V extends string>(values: readonly V[], name: (value: V) => string = (v) => v) =>
  values.map((value) => ({ value, label: name(value) }));

function Gallery() {
  const [appearance, setAppearance] = useState<Appearance>(query.get("appearance") === "bone" ? "bone" : "graphite");
  const [motion, setMotion] = useState<MotionPreference>("system");
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    document.documentElement.dataset["appearance"] = appearance;
  }, [appearance]);

  return (
    <>
      <header className="g-bar">
        <Wordmark size={26} />
        <SegmentedControl label="Appearance" size="sm" value={appearance} onValueChange={setAppearance} options={options(["graphite", "bone"])} />
        <SegmentedControl
          label="Motion"
          size="sm"
          value={motion}
          onValueChange={(next) => {
            setMotion(next);
            setMotionPreference(next);
          }}
          options={options(["system", "full", "reduced"], (v) => `${v} motion`)}
        />
        <SegmentedControl label="Language" size="sm" value={lang} onValueChange={setLang} options={options(["en", "es"])} />
      </header>
      <main className="g-main">
        <Rarity lang={lang} />
        <Completion lang={lang} />
        <Motion />
        <Playground lang={lang} />
        <AllThemes lang={lang} />
        <Challenges lang={lang} />
        <Badges lang={lang} />
        <Brand />
        <section>
          <h2>Controls</h2>
          <div className="g-pair">
            <Controls appearance="graphite" />
            <Controls appearance="bone" />
          </div>
        </section>
        <Tokens />
      </main>
    </>
  );
}

function Playground({ lang }: { lang: Lang }) {
  const stage = useRef<ToastStageHandle>(null);
  const count = useRef(0);
  const [theme, setTheme] = useState<ToastTheme>("unlockd");
  const [position, setPosition] = useState<Corner>("top-right");
  const [scene, setScene] = useState<SceneName>("dusk");
  const [sample, setSample] = useState<Sample>("short");
  const [opacity, setOpacity] = useState(0.92);
  const [scale, setScale] = useState(1);
  const [duration, setDuration] = useState(4000);
  const [sound, setSound] = useState(false);
  const [active, setActive] = useState(false);
  const push = () => stage.current?.push(sampleToast(sample, lang, count.current++));

  return (
    <section>
      <h2>Notification</h2>
      <div className="g-play">
        <div className="g-screen">
          <GameScene scene={scene} />
          <ToastStage
            ref={stage}
            position={position}
            theme={theme}
            opacity={opacity}
            scale={scale}
            durationMs={duration}
            sound={sound}
            lang={lang}
            onActiveChange={setActive}
          />
        </div>
        <div className="g-panel">
          <SegmentedControl label="Theme" size="sm" className="g-wrap" value={theme} onValueChange={setTheme} options={options(TOAST_THEMES, (t) => THEME_INFO[t].label)} />
          <SegmentedControl label="Position" size="sm" className="g-wrap g-three" value={position} onValueChange={setPosition} options={options(CORNERS)} />
          <SegmentedControl label="Content" size="sm" className="g-wrap" value={sample} onValueChange={setSample} options={options(SAMPLES)} />
          <SegmentedControl label="Scene" size="sm" value={scene} onValueChange={setScene} options={options(["dusk", "noon"])} />
          <Slider label="Opacity" min={0.3} max={1} step={0.01} value={opacity} onValueChange={setOpacity} format={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Scale" min={0.75} max={1.5} step={0.05} value={scale} onValueChange={setScale} format={(v) => v.toFixed(2)} />
          <Slider label="Duration" min={2000} max={10000} step={500} value={duration} onValueChange={setDuration} format={(v) => `${v / 1000} s`} />
          <Switch label="Sound" checked={sound} onCheckedChange={setSound} />
          <div className="g-row">
            <Button variant="primary" onClick={push}>Play</Button>
            <Button onClick={() => [0, 1, 2].forEach(push)}>Queue three</Button>
            <Button variant="quiet" onClick={() => stage.current?.clear()}>Clear</Button>
            <Led state={active ? "live" : "standby"} label={active ? "Playing" : "Idle"} />
          </div>
        </div>
      </div>
    </section>
  );
}

const TASKS = [
  { id: 1, badge: "split-clock", en: ["Under Two Minutes", "Finish the level in less than two minutes without the checkpoint"], es: ["En menos de dos minutos", "Termina el nivel en menos de dos minutos sin usar el punto de control"] },
  { id: 2, badge: "gone-fishing", en: ["Dry Boots", "Cross the marsh without touching the water"], es: ["Botas secas", "Cruza la marisma sin tocar el agua"] },
] as const;

function Challenges({ lang }: { lang: Lang }) {
  const [count, setCount] = useState(2);
  const [detail, setDetail] = useState<ChallengeDetail>("title");
  const [opacity, setOpacity] = useState(0.85);
  const list = TASKS.slice(0, count).map(({ id, badge, ...text }) => ({
    id, title: text[lang][0], description: text[lang][1], badge_url: toDataUri(getBadge(badge)),
  }));
  return (
    <section id="challenges">
      <div className="g-head">
        <h2>Challenges in progress</h2>
        <SegmentedControl label="Detail" size="sm" value={detail} onValueChange={setDetail} options={options(CHALLENGE_DETAILS)} />
        <Slider label="Opacity" min={0.3} max={1} step={0.05} value={opacity} onValueChange={setOpacity} />
        <Button size="sm" onClick={() => setCount((n) => (n + 1) % 3)}>One more, or none</Button>
      </div>
      <div className="g-themes">
        {TOAST_THEMES.map((theme, i) => (
          <figure key={theme}>
            <div className="g-screen g-screen--small">
              <GameScene scene={i % 2 ? "noon" : "dusk"} />
              <div style={{ position: "absolute", right: 16, bottom: 16 }}>
                <ChallengeTray challenges={list} theme={theme} detail={detail} opacity={opacity} lang={lang} />
              </div>
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}

function AllThemes({ lang }: { lang: Lang }) {
  const [sample, setSample] = useState<Sample>("short");
  const handles = useRef(new Map<ToastTheme, UnlockToastHandle>());
  return (
    <section>
      <div className="g-head">
        <h2>All six, at rest</h2>
        <SegmentedControl label="Content" size="sm" value={sample} onValueChange={setSample} options={options(SAMPLES)} />
        <Button size="sm" onClick={() => handles.current.forEach((handle) => void handle.play())}>Play all</Button>
      </div>
      <div className="g-themes">
        {TOAST_THEMES.map((theme, i) => (
          <figure key={theme}>
            <div className="g-screen g-screen--small">
              <GameScene scene={i % 2 ? "noon" : "dusk"} />
              <UnlockToast
                ref={(handle) => {
                  if (handle) handles.current.set(theme, handle);
                  return () => void handles.current.delete(theme);
                }}
                theme={theme}
                toast={sampleToast(sample, lang, i * 3 + 1)}
                lang={lang}
                stay
              />
            </div>
            <figcaption>
              <strong>{THEME_INFO[theme].label}</strong> {THEME_INFO[theme].note[lang]}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Badges({ lang }: { lang: Lang }) {
  const handles = useRef(new Map<string, BadgeUnlockHandle>());
  return (
    <section>
      <h2>Badges</h2>
      <p className="g-note">Click one to unlock it.</p>
      <ul className="g-badges">
        {BADGES.map((badge) => (
          <li key={badge.id}>
            <button type="button" onClick={() => void handles.current.get(badge.id)?.play()}>
              <BadgeUnlock
                ref={(handle) => {
                  if (handle) handles.current.set(badge.id, handle);
                  return () => void handles.current.delete(badge.id);
                }}
                art={badge}
                size={96}
                unlocked={badge.points !== 25}
              />
              <strong>{badge[lang].title}</strong>
              <span>{badge[lang].description}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="g-row">
        {BADGES.map((badge) => <Badge key={badge.id} art={badge} size={40} />)}
      </div>
      <div className="g-row">
        {BADGES.map((badge) => <Badge key={badge.id} art={badge} size={40} locked />)}
      </div>
    </section>
  );
}

function Brand() {
  return (
    <section>
      <h2>Mark, wordmark, LED</h2>
      <div className="g-pair">
        {(["graphite", "bone"] as const).map((appearance) => (
          <div key={appearance} data-appearance={appearance} className="g-panel g-panel--brand">
            <Wordmark size={56} />
            <div className="g-row">
              {[128, 64, 32, 16].map((size) => <LogoMark key={size} size={size} />)}
            </div>
            <div className="g-row">
              <Led state="live" /> Connected <Led state="standby" /> Standby <Led state="offline" /> Offline
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Controls({ appearance }: { appearance: Appearance }) {
  const [on, setOn] = useState(true);
  const [value, setValue] = useState(60);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [reveal, setReveal] = useState(false);
  const [open, setOpen] = useState(false);
  const cover = useRef<HTMLButtonElement>(null);
  return (
    <div data-appearance={appearance} className="g-panel g-panel--controls">
      <div className="g-row">
        <Button variant="primary">Connect account</Button>
        <Button icon={<Icon name="folder" size={18} />}>Choose file</Button>
        <Button variant="quiet">Not now</Button>
        <Button variant="danger">Unlink game</Button>
      </div>
      <div className="g-row">
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
        <Button disabled>Disabled</Button>
        <Button busy>Looking for games</Button>
        <Button href="#link">Link</Button>
        <IconButton label="Search" icon={<Icon name="search" />} />
        <IconButton label="Add game" variant="secondary" icon={<Icon name="plus" />} />
      </div>
      <TextField label="Username" placeholder="Your RetroAchievements name" hint="The one on your profile page." />
      <TextField
        label="Password"
        type={reveal ? "text" : "password"}
        defaultValue="hunter"
        error="RetroAchievements did not accept that password. Check it and try again."
        suffix={<IconButton label={reveal ? "Hide password" : "Show password"} icon={<Icon name={reveal ? "eye-off" : "eye"} />} onClick={() => setReveal(!reveal)} />}
      />
      <Switch label="Play a sound" description="Quiet, and different for each style." checked={on} onCheckedChange={setOn} />
      <Switch label="Start with the system" checked={!on} onCheckedChange={(next) => setOn(!next)} />
      <Slider label="Opacity" min={30} max={100} value={value} onValueChange={setValue} format={(v) => `${v}%`} />
      <div className="g-row">
        <SegmentedControl label="Filter" value={on ? "all" : "locked"} onValueChange={(v) => setOn(v === "all")} options={options(["all", "locked"])} />
        <SegmentedControl
          label="View" iconsOnly value={view} onValueChange={setView}
          options={[
            { value: "grid", label: "Grid", icon: <Icon name="grid" /> },
            { value: "list", label: "List", icon: <Icon name="list" /> },
          ]}
        />
      </div>
      <Progress label="Set progress" value={12} max={96} />
      <Progress label="Set progress" value={96} max={96} mastery />
      <div className="g-icons">{ICONS.map((name) => <Icon key={name} name={name} />)}</div>
      <button ref={cover} type="button" className="g-cover" onClick={() => setOpen(true)}>
        <Badge id="final-form" size="100%" alt="Open the dialog" />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Unlink this game"
        onOpened={(panel) => travel(cover.current, panel.querySelector("[data-cover]"))}
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(false)}>Keep it</Button>
            <Button variant="danger" onClick={() => setOpen(false)}>Unlink game</Button>
          </>
        }
      >
        <div className="g-dialog">
          <span data-cover className="g-dialog__cover"><Badge id="final-form" size="100%" /></span>
          <p>Unlockd will forget this game. Its files, saves and achievements stay where they are.</p>
        </div>
      </Dialog>
    </div>
  );
}

function Tokens() {
  const names = ["bg", "panel", "raised", "line", "edge", "text", "muted", "signal", "live", "standby", "gold", "danger",
    "tier-common", "tier-uncommon", "tier-rare", "tier-epic", "tier-legendary"];
  return (
    <section>
      <h2>Tokens</h2>
      <div className="g-pair">
        {(["graphite", "bone"] as const).map((appearance) => (
          <div key={appearance} data-appearance={appearance} className="g-panel g-swatches">
            {names.map((name) => (
              <div key={name}><i style={{ background: `var(--${name})` }} />{name}</div>
            ))}
          </div>
        ))}
      </div>
      <h1 style={{ marginBlock: 32 }}>Grey turns to colour</h1>
    </section>
  );
}

/** `?shot=theme&scene=noon&sample=long&opacity=0.3&corner=top-right`: one toast, full frame, scrubbable. */
function Shot({ query }: { query: URLSearchParams }) {
  const handle = useRef<UnlockToastHandle>(null);
  useEffect(() => {
    Object.assign(window, { toast: handle.current });
  }, []);
  const corner = (query.get("corner") ?? "top-left") as Corner;
  const [edge, align] = corner.split("-") as ["top", "left"];
  return (
    <div className="ut-stage" data-viewport="" data-edge={edge} data-align={align}>
      <GameScene scene={(query.get("scene") ?? "dusk") as SceneName} />
      <UnlockToast
        ref={handle}
        theme={query.get("shot") as ToastTheme}
        toast={sampleToast((query.get("sample") ?? "short") as Sample, (query.get("lang") ?? "en") as Lang, Number(query.get("i") ?? 1))}
        opacity={Number(query.get("opacity") ?? 0.92)}
        scale={Number(query.get("scale") ?? 1)}
        durationMs={1500}
        lang={(query.get("lang") ?? "en") as Lang}
        edge={edge}
        align={align}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>{query.has("shot") ? <Shot query={query} /> : <Gallery />}</StrictMode>,
);
