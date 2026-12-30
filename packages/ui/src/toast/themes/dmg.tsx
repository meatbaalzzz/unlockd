import { gsap } from "gsap";
import { useId } from "react";
import type { ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import "./dmg.css";

// The four shades, dark to light, as 0..1 channel values for the filter below.
const SHADES = [
  [0.102, 0.165, 0.125],
  [0.278, 0.376, 0.227],
  [0.576, 0.643, 0.353],
  [0.788, 0.816, 0.537],
] as const;

const channel = (i: 0 | 1 | 2): string => SHADES.map((shade) => shade[i]).join(" ");

/** An SVG filter that leaves a picture in the four shades. */
export function ShadesFilter({ id }: { id: string }) {
  return (
    <svg className="ut-d__defs" aria-hidden="true" width="0" height="0">
      <filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="0.34 0.6 0.14 0 -0.02  0.34 0.6 0.14 0 -0.02  0.34 0.6 0.14 0 -0.02  0 0 0 1 0" />
        <feComponentTransfer>
          <feFuncR type="discrete" tableValues={channel(0)} />
          <feFuncG type="discrete" tableValues={channel(1)} />
          <feFuncB type="discrete" tableValues={channel(2)} />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}

/** Everything, badge included, in four shades. Moves the way a tile layer scrolls: in jumps. */
export const dmg: ToastThemeModule = {
  View({ toast }) {
    const filter = `ut-dmg-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
    return (
      <div className="ut-d" data-part="all">
        <ShadesFilter id={filter} />
        <span className="ut-bg ut-d__shadow" />
        <span className="ut-bg ut-d__bg" />
        <span className="ut-d__frame" />
        <span className="ut-d__badge" data-part="ink">
          <span style={{ filter: `url(#${filter})` }}>
            <ToastBadge toast={toast} />
          </span>
        </span>
        <span className="ut-d__title ut-clamp" data-part="ink">{toast.title}</span>
        <span className="ut-d__foot">
          <span className="ut-d__desc ut-clamp" data-part="ink">{toast.description}</span>
          {toast.points ? <span className="ut-d__points" data-part="points">{toast.points}</span> : null}
        </span>
      </div>
    );
  },

  enter({ part, dir }) {
    return gsap
      .timeline()
      .fromTo(part("all"), { yPercent: dir * 100, y: dir * 48 }, { yPercent: 0, y: 0, duration: 0.42, ease: "steps(9)" }, 0)
      .fromTo(part("ink"), { opacity: 0 }, { opacity: 1, duration: 0.27, ease: "steps(3)" }, 0.42)
      .fromTo(part("points"), { visibility: "hidden" }, { visibility: "visible", duration: 0.001 }, 0.72)
      .fromTo(part("points"), { y: -8 }, { y: 0, duration: 0.16, ease: "steps(2)" }, 0.72);
  },

  exit({ part, dir }) {
    return gsap
      .timeline()
      .to([part("ink"), part("points")].flat(), { opacity: 0, duration: 0.2, ease: "steps(3)" }, 0)
      .to(part("all"), { yPercent: dir * 100, y: dir * 48, duration: 0.36, ease: "steps(8)" }, 0.24);
  },
};
