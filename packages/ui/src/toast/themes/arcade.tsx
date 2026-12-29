import { gsap } from "gsap";
import { kindLabel, pointsUnit } from "../copy";
import { blinks, type ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import "./arcade.css";

/** A tube warming up: a dot, a line, then the picture. Everything centred, like attract mode. */
export const arcade: ToastThemeModule = {
  View({ toast, lang }) {
    return (
      <div className="ut-a">
        <div className="ut-a__tube" data-part="tube">
          <span className="ut-bg ut-a__bg" />
          <span className="ut-a__row">
            <span className="ut-a__kind" data-part="blink">
              {toast.kind === "connected" ? "" : kindLabel(toast, lang)}
            </span>
            <span className="ut-a__badge" data-part="text">
              <ToastBadge toast={toast} />
            </span>
            <span className="ut-a__points" data-part="blink">
              {toast.points ? `${toast.points} ${pointsUnit(toast.points, lang)}` : ""}
            </span>
          </span>
          <span className="ut-a__title ut-clamp" data-part="title">{toast.title}</span>
          <span className="ut-a__desc ut-clamp" data-part="text">{toast.description}</span>
          <span className="ut-a__lines" />
          <span className="ut-a__flash" data-part="flash" />
        </div>
        <span className="ut-a__beam" data-part="beam" />
      </div>
    );
  },

  enter({ part, hold }) {
    const beam = part("beam");
    return gsap
      .timeline()
      .set(part("tube"), { clipPath: "inset(50% 0% 50% 0%)" }, 0)
      .fromTo(beam, { opacity: 1, scaleX: 0.01, scaleY: 1.6 }, { scaleX: 1, scaleY: 1, duration: 0.18, ease: "power3.out" }, 0)
      .to(part("tube"), { clipPath: "inset(0% 0% 0% 0%)", duration: 0.24, ease: "expo.out" }, 0.2)
      .to(beam, { opacity: 0, duration: 0.1, ease: "none" }, 0.22)
      .fromTo(part("flash"), { opacity: 0.85 }, { opacity: 0, duration: 0.3, ease: "steps(5)" }, 0.2)
      .fromTo(part("text"), { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "steps(2)", stagger: 0.44 }, 0.36)
      .fromTo(part("title"), { opacity: 0 }, { opacity: 1, duration: 0.14, ease: "steps(1)", repeat: 2 }, 0.42)
      .addLabel("ready", 0.9)
      .fromTo(part("blink"), { opacity: 1 }, { opacity: 0, duration: 0.42, ease: "steps(1)", repeat: blinks(hold, 0.42, 7), yoyo: true }, 0.9);
  },

  exit({ part }) {
    const beam = part("beam");
    return gsap
      .timeline()
      .to(part("tube"), { clipPath: "inset(50% 0% 50% 0%)", duration: 0.14, ease: "power3.in" }, 0)
      .set(beam, { opacity: 1, scaleX: 1, scaleY: 1 }, 0.12)
      .to(beam, { scaleX: 0.012, scaleY: 1.8, duration: 0.2, ease: "power3.inOut" }, 0.16)
      .to(beam, { opacity: 0, duration: 0.22, ease: "power1.in" }, 0.38);
  },
};
