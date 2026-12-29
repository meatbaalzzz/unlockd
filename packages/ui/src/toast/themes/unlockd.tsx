import { gsap } from "gsap";
import { unlockTimeline } from "../../motion/unlock";
import { pointsUnit } from "../copy";
import type { ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import "./unlockd.css";

/** Ours: the badge stands proud of the panel, fills with colour, and the LED goes green. */
export const unlockd: ToastThemeModule = {
  View({ toast, lang }) {
    return (
      <div className="ut-u" data-part="all">
        <div className="ut-u__panel" data-part="panel">
          <span className="ut-bg ut-u__bg" />
          <span className="ut-u__led" data-part="led" data-lit="live" />
        </div>
        <span className="ut-u__badge" data-part="badge">
          <ToastBadge toast={toast} fill={toast.kind !== "connected"} />
        </span>
        <span className="ut-u__text">
          <span className="ut-u__title ut-clamp" data-part="line">{toast.title}</span>
          <span className="ut-u__desc ut-clamp" data-part="line">{toast.description}</span>
        </span>
        {toast.points ? (
          <span className="ut-u__points" data-part="line">
            <span className="ut-u__number" data-part="number">{String(toast.points)}</span>
            <span className="ut-u__unit">{pointsUnit(toast.points, lang)}</span>
          </span>
        ) : null}
      </div>
    );
  },

  enter({ part, dir, toast, undo }) {
    const badge = part("badge");
    const tl = gsap.timeline();
    tl.set(part("led"), { attr: { "data-lit": "standby" } }, 0)
      .fromTo(part("panel"), { y: dir * 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: "power2.out" }, 0)
      .fromTo(badge, { y: dir * 44, opacity: 0 }, { y: 0, opacity: 1, duration: 0.42, ease: "back.out(1.5)" }, 0.04)
      .fromTo(part("line"), { y: dir * 8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: "power2.out", stagger: 0.05 }, 0.14);

    const target = badge[0]?.querySelector('[data-unlock="colour"]')?.parentElement;
    if (target) {
      const unlock = unlockTimeline(target);
      const at = 0.44;
      tl.add(unlock, at);
      const full = at + (unlock.labels["full"] ?? 0);
      tl.set(part("led"), { attr: { "data-lit": "live" } }, full);
      if (toast.points) {
        const count = { value: 0 };
        const write = (value: number) => {
          for (const element of part("number")) element.textContent = String(value);
        };
        undo(() => write(toast.points ?? 0));
        tl.call(write, [0], 0.001).to(
          count,
          {
            value: toast.points,
            duration: full - at,
            ease: "none",
            onUpdate: () => write(Math.round(count.value)),
          },
          at,
        );
      }
    } else {
      tl.set(part("led"), { attr: { "data-lit": "live" } }, 0.6);
    }
    return tl;
  },

  exit({ part, dir }) {
    return gsap
      .timeline()
      .to(part("all"), { y: dir * 12, opacity: 0, duration: 0.22, ease: "power2.in" });
  },
};
