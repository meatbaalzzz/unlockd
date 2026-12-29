import { gsap } from "gsap";
import type { ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import "./cart64.css";

/** A grey cartridge drops, meets the slot, and gets pushed home with a click. */
export const cart64: ToastThemeModule = {
  View({ toast }) {
    return (
      <div className="ut-c">
        <div className="ut-c__well">
          <div className="ut-c__cart" data-part="cart">
            <span className="ut-bg ut-c__skirt" />
            <span className="ut-bg ut-c__shell">
              <span className="ut-c__grip" />
              <span className="ut-c__grip" />
            </span>
            <div className="ut-c__label">
              <span className="ut-bg ut-c__paper" />
              <span className="ut-c__badge">
                <ToastBadge toast={toast} />
              </span>
              <span className="ut-c__text">
                <span className="ut-c__title ut-clamp">{toast.title}</span>
                <span className="ut-c__desc ut-clamp">{toast.description}</span>
              </span>
              {toast.points ? <span className="ut-c__points" data-part="points">{toast.points}</span> : null}
            </div>
          </div>
        </div>
        <div className="ut-c__slot" data-part="slot">
          <span className="ut-c__led" data-part="led" data-lit="on" />
        </div>
      </div>
    );
  },

  enter({ part }) {
    const cart = part("cart");
    const slot = part("slot");
    return gsap
      .timeline()
      .set(part("led"), { attr: { "data-lit": "off" } }, 0)
      .fromTo(slot, { opacity: 0, scaleX: 0.86 }, { opacity: 1, scaleX: 1, duration: 0.2, ease: "power2.out" }, 0)
      .fromTo(cart, { opacity: 0 }, { opacity: 1, duration: 0.1, ease: "none" }, 0.14)
      .fromTo(cart, { y: -150, rotation: -3 }, { y: -16, rotation: 0, duration: 0.3, ease: "power2.in" }, 0.14)
      .to(cart, { y: -23, duration: 0.09, ease: "power2.out" })
      .to(cart, { y: -16, duration: 0.09, ease: "power2.in" })
      .addLabel("push", "+=0.03")
      .to(cart, { y: 4, duration: 0.08, ease: "power3.in" }, "push")
      .to(slot, { y: 4, duration: 0.04, ease: "none" }, "push+=0.06")
      .to([cart, slot].flat(), { y: 0, duration: 0.42, ease: "elastic.out(1, 0.42)" }, "push+=0.1")
      .set(part("led"), { attr: { "data-lit": "on" } }, "push+=0.1")
      .fromTo(part("points"), { scale: 0, rotation: -40 }, { scale: 1, rotation: -8, duration: 0.36, ease: "back.out(2.4)" }, "push+=0.16");
  },

  exit({ part }) {
    const cart = part("cart");
    return gsap
      .timeline()
      .set(part("led"), { attr: { "data-lit": "off" } }, 0)
      .to(cart, { y: 5, duration: 0.09, ease: "power2.out" }, 0)
      .to(cart, { y: -30, duration: 0.14, ease: "power3.out" })
      .to(cart, { y: -140, rotation: 3, opacity: 0, duration: 0.26, ease: "power2.in" }, "+=0.08")
      .to(part("slot"), { opacity: 0, scaleX: 0.86, duration: 0.18, ease: "power2.in" }, "-=0.06");
  },
};
