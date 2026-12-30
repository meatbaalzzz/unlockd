import "../toast/toast.css"; // before ours, which overrides it
import "./challenge.css";
import { gsap } from "gsap";
import { useId, useRef, useState } from "react";
import { MARK } from "../brand/mark";
import { Badge } from "../badges/Badge";
import { slip, type Side } from "../motion/gestures";
import { useLayout } from "../motion/layout";
import { prefersReducedMotion } from "../motion/motion";
import type { Align, Edge } from "../toast/theme";
import { ShadesFilter } from "../toast/themes/dmg";
import { FRAME } from "../toast/themes/super16";
import { clampOpacity } from "../toast/UnlockToast";
import type { Challenge, ChallengeDetail, Lang, ToastTheme } from "../types";

export interface ChallengeTrayProps {
  /** The ones in progress. One that is gone from the list leaves the screen. */
  challenges: readonly Challenge[];
  theme: ToastTheme;
  detail?: ChallengeDetail;
  /** Background only, 0.3 to 1. With only the badge there is no background, so the badge fades. */
  opacity?: number;
  scale?: number;
  lang?: Lang;
  /** Where the tray is. They come from that side and go back to it. */
  edge?: Edge;
  align?: Align;
  /** The last one has left the screen. */
  onEmpty?: () => void;
  /** Nothing moves and nothing is announced. For measuring. */
  still?: boolean;
}

/** What fits without covering the game. The rest is a number. */
const MOST: Record<ChallengeDetail, number> = { badge: 8, title: 4, full: 3 };

const LABEL: Record<Lang, { list: string; more: (n: number) => string }> = {
  en: { list: "Challenges in progress", more: (n) => `+${n} more` },
  es: { list: "Desafíos en curso", more: (n) => `+${n} más` },
};

/** The challenges you are in the middle of. At rest nothing in it moves, because it may stay for minutes. */
export function ChallengeTray({
  challenges, theme, detail = "title", opacity = 0.85, scale = 1, lang = "en",
  edge = "bottom", align = "right", onEmpty, still = false,
}: ChallengeTrayProps) {
  const most = MOST[detail];
  const shown = challenges.slice(0, most);
  const root = useRef<HTMLUListElement>(null);
  // What was on screen a moment ago stays until it has left.
  const [present, setPresent] = useState<readonly Challenge[]>(shown);
  const wanted = new Set(shown.map((c) => c.id));
  const known = new Set(present.map((c) => c.id));
  const items = [...present.map((old) => shown.find((c) => c.id === old.id) ?? old), ...shown.filter((c) => !known.has(c.id))];
  const side: Side = align === "center" ? edge : align;
  const key = shown.map((c) => c.id).join();

  const empty = useRef(onEmpty);
  empty.current = onEmpty;
  const entered = useRef(new Set<number>());
  const places = useRef(new Map<number, DOMRect>());
  const latest = useRef(items);
  latest.current = items;
  const target = useRef(wanted);
  target.current = wanted;

  useLayout(() => {
    if (still) return;
    if (latest.current.length !== present.length) setPresent(latest.current);
    const faces = [...(root.current?.querySelectorAll<HTMLElement>("[data-challenge]") ?? [])];
    for (const face of faces) {
      const id = Number(face.dataset["challenge"]);
      const inside = entered.current.has(id);
      if (wanted.has(id) && !inside) {
        entered.current.add(id);
        slip(face, "in", side);
      } else if (!wanted.has(id) && inside) {
        entered.current.delete(id);
        slip(face, "out", side, {
          onDone: () => {
            if (target.current.has(id)) return;
            setPresent((all) => all.filter((c) => c.id !== id));
          },
        });
      }
    }
  }, [key, still]);

  // The others take the place of the one that left, instead of jumping there.
  useLayout(() => {
    if (still) return;
    const before = places.current;
    places.current = new Map();
    for (const row of root.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []) {
      const id = Number(row.dataset["row"]);
      const now = row.getBoundingClientRect();
      places.current.set(id, now);
      const old = before.get(id);
      if (!old || prefersReducedMotion()) continue;
      const [x, y] = align === "right" ? [old.right - now.right, old.top - now.top] : [old.left - now.left, old.top - now.top];
      if (Math.abs(x) + Math.abs(y) > 1) gsap.fromTo(row, { x, y }, { x: 0, y: 0, duration: 0.28, ease: "power3.out", clearProps: "transform", overwrite: true });
    }
  }, [items.map((c) => c.id).join(), detail, theme, scale]);

  const gone = items.length === 0;
  const was = useRef(gone);
  useLayout(() => {
    if (gone && !was.current) empty.current?.();
    was.current = gone;
  }, [gone]);

  const extra = challenges.length - shown.length;
  return (
    <ul
      ref={root}
      className="uct"
      data-detail={detail}
      data-edge={edge}
      data-align={align}
      style={scale === 1 ? undefined : { zoom: scale }}
      {...(still ? { "aria-hidden": true } : { "aria-label": LABEL[lang].list })}
    >
      {items.map((challenge) => (
        <li key={challenge.id} data-row={challenge.id}>
          <Face challenge={challenge} theme={theme} detail={detail} opacity={opacity} />
        </li>
      ))}
      {extra > 0 ? <li className="uct__more"><span>{detail === "badge" ? `+${extra}` : LABEL[lang].more(extra)}</span></li> : null}
    </ul>
  );
}

function Face({ challenge, theme, detail, opacity }: {
  challenge: Challenge;
  theme: ToastTheme;
  detail: ChallengeDetail;
  opacity: number;
}) {
  const filter = `uc-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { title, description, badge_url } = challenge;
  return (
    <div
      className="ut uc"
      data-challenge={challenge.id}
      data-theme={theme}
      data-detail={detail}
      style={{ ["--ut-opacity" as string]: clampOpacity(opacity) }}
    >
      {theme === "dmg" ? <ShadesFilter id={filter} /> : null}
      <span className="ut-bg uc__bg" />
      {theme === "super16" ? <span className="uc__frame" style={{ borderImageSource: `url("${FRAME}")` }} /> : null}
      <span className="uc__badge" style={theme === "dmg" ? { filter: `url(#${filter})` } : undefined}>
        <Badge {...(badge_url ? { src: badge_url } : { art: MARK })} size="100%" loading="eager" />
      </span>
      {detail === "badge" ? <span className="u-visually-hidden">{title}</span> : (
        <span className="uc__text">
          <span className="uc__title ut-clamp">{title}</span>
          {detail === "full" && description ? <span className="uc__desc ut-clamp">{description}</span> : null}
        </span>
      )}
      {theme === "arcade" ? <span className="uc__lines" /> : null}
    </div>
  );
}
