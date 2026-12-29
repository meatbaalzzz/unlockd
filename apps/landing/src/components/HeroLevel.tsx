import {
  getBadge, getMotionPreference, toDataUri, ToastStage, UnlockToast, type Toast, type ToastStageHandle,
} from "@unlockd/ui";
import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";
import type { Lang } from "../config";
import type { Copy } from "../i18n";
import { demo, Game, type Input } from "../level/game";
import { publish } from "../level/ram";
import { watch } from "../level/watcher";
import { BURIED, CHEST_X, H, paintFrame, START_X, tables, W } from "../level/world";

interface Props { lang: Lang; copy: Copy["hero"] }

const KEYS: Record<string, keyof Input> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "jump", " ": "jump",
  a: "left", d: "right", w: "jump", z: "jump",
};

const toastFor = (index: number, lang: Lang): Toast => {
  const { badge } = BURIED[index]!;
  return { kind: "achievement", ...badge[lang], points: badge.points, badge_url: toDataUri(badge), game: null };
};

const masteryToast = (lang: Lang): Toast => {
  const badge = getBadge("nothing-left");
  return { kind: "mastery", ...badge[lang], points: null, badge_url: toDataUri(badge), game: null };
};

/** Moments in the `unlockd` toast: when its badge starts to fill, and when it is full. */
const FILL_AT = 0.44;
const FULL_AT = 1.08;

export default function HeroLevel({ lang, copy }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sparks = useRef<HTMLDivElement>(null);
  const stage = useRef<ToastStageHandle>(null);
  const input = useRef<Input>({ left: false, right: false, jump: false });
  const controls = useRef({ play: () => {}, stop: () => {} });
  const lastSpark = useRef(0);
  const [earned, setEarned] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [touched, setTouched] = useState(false);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const box = root.current;
    const context = canvas.current?.getContext("2d", { alpha: false });
    if (!box || !context) return;
    const reduced = getMotionPreference() === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const veils = [...document.querySelectorAll<HTMLElement>("[data-veil]")];
    const [grey, colour] = tables();
    const game = new Game();
    const unlocked = watch();
    const filled = BURIED.map(() => 0);
    const flood = { px: 0, done: false };
    const timelines: gsap.core.Timeline[] = [];
    let view = { buffer: new Uint8Array(0), width: 0, height: 0, camera: 0 };
    let image: ImageData | null = null;
    let words = new Uint32Array(0);
    let px = 3;
    let mode: "waiting" | "demo" | "play" | "rest" = "waiting";
    let handle = 0;
    let last = 0;
    let debt = 0;

    if (reduced) {
      // Same place, same badge, none of the journey.
      while (!game.chest) game.step(demo(game));
      for (const i of unlocked(game.ram)) filled[i] = 16;
      for (let i = 0; i < 20; i++) game.step({ left: false, right: false, jump: false });
      flood.done = true;
      mode = "rest";
      publish(game.ram);
      setEarned(1);
    }

    const draw = () => {
      if (!image || !view.width) return;
      const target = Math.round(game.x - view.width / 2);
      view.camera = Math.max(0, Math.min(W - view.width, target));
      paintFrame(view, { ...game, x: game.x, y: game.y, filled });
      const { buffer, width, height } = view;
      const line = flood.done ? -9 : height - Math.floor(flood.px / px);
      for (let y = 0; y < height; y++) {
        const start = y * width;
        const edge = !flood.done && flood.px > 0 && y === line;
        for (let i = start; i < start + width; i++) {
          const value = buffer[i] ?? 0;
          // The two rows above the flood mix, so it climbs like paint and not like a blind.
          const wet = y > line || (y > line - 3 && flood.px > 0 && (i + y) % (line - y + 2) === 0);
          words[i] = (edge ? 0xffe6f4f8 : wet ? colour[value] : grey[value]) ?? 0;
        }
      }
      context.putImageData(image, 0, 0);
    };

    const raiseFlood = (at: number) => {
      // It does not stop at the edge of the level: the button and the logo are next.
      const top = box.getBoundingClientRect().top;
      const above = veils.map((veil) => {
        const area = veil.getBoundingClientRect();
        return { veil, from: box.clientHeight + top - area.bottom, tall: Math.max(1, area.height) };
      });
      const total = Math.max(box.clientHeight, ...above.map(({ from, tall }) => from + tall));
      const rows = Math.ceil(total / px / 3);
      const tl = gsap.timeline({ delay: at });
      tl.to(flood, {
        px: total,
        duration: 1.15,
        ease: `steps(${rows})`,
        onUpdate: () => {
          draw();
          for (const { veil, from, tall } of above) {
            const lit = Math.max(0, Math.min(tall, flood.px - from));
            veil.style.clipPath = `inset(0 0 ${lit}px 0)`;
          }
        },
        onComplete: () => {
          flood.done = true;
          for (const veil of veils) veil.style.display = "none";
          draw();
        },
      });
      timelines.push(tl);
    };

    const unlock = (index: number) => {
      stage.current?.push(toastFor(index, lang));
      const count = filled.filter(Boolean).length + 1;
      setEarned(count);
      if (reduced) {
        filled[index] = 16;
      } else {
        filled[index] = 0.01;
        const tl = gsap.timeline();
        const fill = { rows: 0 };
        tl.to(fill, {
          rows: 16, duration: FULL_AT - FILL_AT, ease: "steps(16)",
          onUpdate: () => { filled[index] = Math.max(0.01, fill.rows); draw(); },
        }, FILL_AT);
        timelines.push(tl);
        if (!flood.done && flood.px === 0) raiseFlood(FULL_AT);
      }
      if (count === BURIED.length) stage.current?.push(masteryToast(lang));
    };

    const loop = (now: number) => {
      handle = requestAnimationFrame(loop);
      debt = Math.min(100, debt + now - last);
      last = now;
      let stepped = false;
      while (debt >= 1000 / 60) {
        debt -= 1000 / 60;
        stepped = true;
        game.step(mode === "demo" ? demo(game) : input.current);
        publish(game.ram);
        for (const index of unlocked(game.ram)) unlock(index);
      }
      if (stepped) draw();
      if (mode === "demo" && game.chest && game.pose === "idle") rest();
    };
    const run = () => {
      cancelAnimationFrame(handle);
      last = performance.now();
      debt = 0;
      handle = requestAnimationFrame(loop);
    };
    const rest = () => {
      mode = "rest";
      cancelAnimationFrame(handle);
      draw();
    };

    controls.current = {
      play: () => {
        if (mode === "play") return;
        mode = "play";
        input.current = { left: false, right: false, jump: false };
        setPlaying(true);
        setTouched(true);
        run();
      },
      stop: () => {
        if (mode !== "play") return;
        setPlaying(false);
        rest();
      },
    };

    const measure = () => {
      px = Number.parseFloat(getComputedStyle(box).getPropertyValue("--px")) || 3;
      const width = Math.min(W, Math.ceil(box.clientWidth / px));
      const height = Math.min(H, Math.round(box.clientHeight / px));
      setNarrow(box.clientWidth < 560);
      if (width === view.width && height === view.height) return;
      view = { ...view, buffer: new Uint8Array(width * height), width, height };
      context.canvas.width = width;
      context.canvas.height = height;
      context.canvas.style.width = `${width * px}px`;
      context.canvas.style.height = `${height * px}px`;
      image = context.createImageData(width, height);
      words = new Uint32Array(image.data.buffer);
      draw();
    };
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    measure();
    box.dataset["ready"] = "";

    // Off screen it neither starts nor keeps running.
    const sight = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      if (entry.isIntersecting && mode === "waiting") {
        mode = "demo";
        run();
      } else if (!entry.isIntersecting && mode === "play") controls.current.stop();
    }, { threshold: 0.12 });
    sight.observe(box);

    const launcher = document.querySelector<HTMLElement>("[data-play]");
    const launch = () => {
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: "end", behavior: reduced ? "auto" : "smooth" });
      controls.current.play();
    };
    launcher?.addEventListener("click", launch);

    return () => {
      cancelAnimationFrame(handle);
      resize.disconnect();
      sight.disconnect();
      launcher?.removeEventListener("click", launch);
      for (const tl of timelines) tl.kill();
    };
  }, [lang]);

  const spawnSparks = (event: React.PointerEvent, count: number) => {
    if (playing || event.pointerType !== "mouse") return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const layer = sparks.current;
    const box = root.current;
    if (!layer || !box) return;
    const now = performance.now();
    if (count === 2 && now - lastSpark.current < 42) return;
    lastSpark.current = now;
    const rect = box.getBoundingClientRect();
    const baseX = event.clientX - rect.left;
    const baseY = event.clientY - rect.top;
    const tones = ["gold", "signal", "cream"] as const;
    for (let i = 0; i < count; i++) {
      const spark = document.createElement("i");
      spark.className = "level__spark";
      spark.dataset["shape"] = Math.random() > 0.45 ? "cross" : "dot";
      spark.dataset["tone"] = tones[Math.floor(Math.random() * tones.length)];
      const x = Math.round((baseX + (Math.random() - 0.5) * 24) / 3) * 3;
      const y = Math.round((baseY + (Math.random() - 0.5) * 24) / 3) * 3;
      const dx = Math.round((Math.random() - 0.5) * 30 / 3) * 3;
      const dy = Math.round((-12 - Math.random() * 24) / 3) * 3;
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;
      spark.style.setProperty("--dx", `${dx}px`);
      spark.style.setProperty("--dy", `${dy}px`);
      spark.addEventListener("animationend", () => spark.remove(), { once: true });
      layer.appendChild(spark);
    }
  };

  const press = (key: keyof Input, down: boolean) => { input.current = { ...input.current, [key]: down }; };
  const hold = (key: keyof Input) => ({
    onPointerDown: (event: React.PointerEvent) => { event.preventDefault(); event.stopPropagation(); press(key, true); },
    onPointerUp: () => press(key, false),
    onPointerCancel: () => press(key, false),
    onPointerLeave: () => press(key, false),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });

  return (
    <>
      <div
        ref={root}
        id="level"
        className="level"
        data-playing={playing || undefined}
        style={{ ["--start" as string]: START_X, ["--end" as string]: CHEST_X - 14, ["--world" as string]: W }}
        role="application"
        aria-label={copy.region}
        tabIndex={0}
        onPointerEnter={(event) => spawnSparks(event, 4)}
        onPointerMove={(event) => spawnSparks(event, 2)}
        onClick={() => controls.current.play()}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) controls.current.stop(); }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (!playing) {
            if (event.key === "Enter") controls.current.play();
            return;
          }
          if (event.key === "Escape") { controls.current.stop(); return; }
          const key = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
          if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          press(key, true);
        }}
        onKeyUp={(event) => {
          const key = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
          if (key) press(key, false);
        }}
      >
        <canvas ref={canvas} className="level__canvas" aria-hidden="true" />
        <div ref={sparks} className="level__sparks" aria-hidden="true" />
        <div className="level__toasts" aria-hidden={!touched}>
          <ToastStage
            ref={stage}
            position={narrow ? "top-center" : "top-right"}
            theme="unlockd"
            scale={narrow ? 0.75 : 1}
            margin={narrow ? 12 : 32}
            durationMs={playing ? 3200 : 6000}
            lang={lang}
          />
          {touched ? null : (
            <div className="level__still"><UnlockToast theme="unlockd" toast={toastFor(0, lang)} lang={lang} decorative /></div>
          )}
        </div>
        {playing ? (
          <>
            <p className="level__keys">{copy.keys}</p>
            <div className="level__pad">
              <button type="button" tabIndex={-1} aria-label={copy.left} {...hold("left")}><Arrow turn={180} /></button>
              <button type="button" tabIndex={-1} aria-label={copy.right} {...hold("right")}><Arrow turn={0} /></button>
              <button type="button" tabIndex={-1} aria-label={copy.stop} className="level__stop" onClick={(event) => { event.stopPropagation(); controls.current.stop(); }}>{copy.stop}</button>
              <button type="button" tabIndex={-1} aria-label={copy.jump} {...hold("jump")}><Arrow turn={-90} /></button>
            </div>
          </>
        ) : null}
      </div>
      <p className="hero__caption">
        <span className="hero__count u-count">
          {`${Math.max(1, earned)} ${copy.of} ${BURIED.length}`}
        </span>
        <span>{earned === BURIED.length ? copy.done : copy.caption}</span>
      </p>
    </>
  );
}

const Arrow = ({ turn }: { turn: number }) => (
  <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" shapeRendering="crispEdges" style={{ rotate: `${turn}deg` }} aria-hidden="true">
    <path d="M5 2h2v2h2v2h2v4H9v2H7v2H5z" />
  </svg>
);
