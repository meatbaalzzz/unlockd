import { gsap } from "gsap";
import type { ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import "./trophy.css";

const PILL = 60;

/** A coin of light that opens sideways into a thin pill, then folds back into the coin. */
export const trophy: ToastThemeModule = {
  View({ toast }) {
    return (
      <div className="ut-t">
        <span className="ut-t__pill" data-part="pill">
          <span className="ut-bg ut-t__bg" />
        </span>
        <span className="ut-t__icon" data-part="icon">
          <ToastBadge toast={toast} />
        </span>
        <span className="ut-t__text" data-part="text">
          <span className="ut-t__title">
            <span className="ut-t__run" data-part="run">{toast.title}</span>
          </span>
          <span className="ut-t__desc">
            <span className="ut-t__run" data-part="run">{toast.description}</span>
          </span>
        </span>
        {toast.points ? <span className="ut-t__points" data-part="text">{toast.points}</span> : null}
      </div>
    );
  },

  enter({ part, align, hold }) {
    const anchor = home(align);
    const coin = [part("pill"), part("icon")].flat();
    // Set outside the timeline, so that GSAP records the untouched styles first and can restore them.
    gsap.set(coin, { left: anchor.left, xPercent: anchor.xPercent, scale: 0 });
    gsap.set(part("pill"), { width: PILL });
    gsap.set(part("icon"), { marginLeft: anchor.nudge });
    const tl = gsap
      .timeline()
      .to(coin, { scale: 1, duration: 0.34, ease: "back.out(1.8)" }, 0)
      .to(part("pill"), { left: "0%", xPercent: 0, width: "100%", duration: 0.56, ease: "power3.inOut" }, 0.46)
      .to(part("icon"), { left: "0%", xPercent: 0, marginLeft: 8, duration: 0.56, ease: "power3.inOut" }, 0.46)
      .fromTo(part("text"), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power1.out" }, 0.86);

    // Text that does not fit glides across once, like a car radio, instead of being cut.
    // If that needs longer than the hold, the hold starts later: half a sentence is no use.
    let ready = 1.16;
    for (const run of part("run") as HTMLElement[]) {
      const line = run.parentElement;
      if (!line || run.scrollWidth <= line.clientWidth + 1) continue;
      const glide = Math.min(7, Math.max(0.8, (run.scrollWidth - line.clientWidth) / 90));
      tl.set(run, { width: "max-content", overflow: "visible" }, 0).fromTo(
        run,
        { left: "0%", xPercent: 0 },
        { left: "100%", xPercent: -100, duration: glide, ease: "sine.inOut" },
        1.8,
      );
      ready = Math.max(ready, 1.8 + glide + 0.7 - hold);
    }
    tl.addLabel("ready", ready);
    return tl;
  },

  exit({ part, align }) {
    const anchor = home(align);
    return gsap
      .timeline()
      .to(part("text"), { opacity: 0, duration: 0.16, ease: "power1.in" }, 0)
      .to(part("pill"), { left: anchor.left, xPercent: anchor.xPercent, width: PILL, duration: 0.42, ease: "power3.inOut" }, 0.1)
      .to(part("icon"), { left: anchor.left, xPercent: anchor.xPercent, marginLeft: anchor.nudge, duration: 0.42, ease: "power3.inOut" }, 0.1)
      .to([part("pill"), part("icon")].flat(), { scale: 0, opacity: 0, duration: 0.2, ease: "power2.in" }, 0.56);
  },
};

/** Where the closed coin sits: against the screen edge the toast is docked to. */
function home(align: "left" | "center" | "right") {
  if (align === "right") return { left: "100%", xPercent: -100, nudge: -8 };
  if (align === "center") return { left: "50%", xPercent: -50, nudge: 0 };
  return { left: "0%", xPercent: 0, nudge: 8 };
}
