import { gsap } from "gsap";
import { toDataUri, type PixelArt } from "../../badges/pixels";
import { pointsUnit } from "../copy";
import { blinks, type ToastThemeModule } from "../theme";
import { ToastBadge } from "../ToastBadge";
import { Typed } from "../Typed";
import "./super16.css";

/** Nine-slice window frame: lit from the top left, four pixels thick. */
export const WINDOW_FRAME: PixelArt = {
  palette: { k: "#0b0d2a", w: "#f7f5ff", l: "#a9b4e6", d: "#6470b4" },
  rows: [
    " kkkkkkk ",
    "kwwwwwwdk",
    "kwllllwdk",
    "kwlkkkwdk",
    "kwlk kwdk",
    "kwlkkkwdk",
    "kwwwwwwdk",
    "kdddddddk",
    " kkkkkkk ",
  ],
};

const CURSOR: PixelArt = {
  palette: { w: "#f7f5ff" },
  rows: ["wwwwwww", " wwwww ", "  www  ", "   w   "],
};

export const FRAME = /* @__PURE__ */ toDataUri(WINDOW_FRAME, 8);
const POINTER = /* @__PURE__ */ toDataUri(CURSOR, 2);

/** A window opens in steps and the text types itself in, one letter at a time. */
export const super16: ToastThemeModule = {
  View({ toast, lang }) {
    return (
      <div className="ut-s">
        <span className="ut-s__window" data-part="window">
          <span className="ut-bg ut-s__bg" />
          <span className="ut-s__frame" style={{ borderImageSource: `url("${FRAME}")` }} />
        </span>
        <span className="ut-s__badge" data-part="badge">
          <ToastBadge toast={toast} />
        </span>
        <span className="ut-s__text">
          <span className="ut-s__title ut-clamp"><Typed text={toast.title} /></span>
          <span className="ut-s__desc ut-clamp"><Typed text={toast.description} /></span>
          {toast.points ? (
            <span className="ut-s__points">
              <Typed text={`+${toast.points} ${pointsUnit(toast.points, lang)}`} />
            </span>
          ) : null}
        </span>
        <img className="ut-s__cursor" data-part="cursor" src={POINTER} alt="" />
      </div>
    );
  },

  enter({ part, hold }) {
    const chars = part("char");
    const typing = Math.min(1.5, chars.length * 0.022);
    return gsap
      .timeline()
      .fromTo(
        part("window"),
        { top: "46%", bottom: "46%", left: "44%", right: "44%" },
        { top: "0%", bottom: "0%", left: "0%", right: "0%", duration: 0.3, ease: "steps(6)" },
        0,
      )
      .fromTo(part("badge"), { visibility: "hidden" }, { visibility: "visible", duration: 0.001 }, 0.34)
      .fromTo(part("badge"), { y: -6 }, { y: 0, duration: 0.18, ease: "steps(3)" }, 0.34)
      .fromTo(
        chars,
        { visibility: "hidden" },
        { visibility: "visible", duration: 0.001, stagger: typing / Math.max(1, chars.length) },
        0.42,
      )
      .fromTo(part("cursor"), { visibility: "hidden" }, { visibility: "visible", duration: 0.001 }, 0.5 + typing)
      .addLabel("ready", 0.5 + typing)
      .fromTo(part("cursor"), { y: 0 }, { y: 4, duration: 0.3, ease: "steps(2)", repeat: blinks(hold, 0.3, 15), yoyo: true }, 0.5 + typing);
  },

  exit({ part }) {
    const inside = [part("badge"), part("char"), part("cursor")].flat();
    return gsap
      .timeline()
      .set(inside, { visibility: "hidden" }, 0)
      .to(part("window"), { top: "46%", bottom: "46%", left: "44%", right: "44%", duration: 0.24, ease: "steps(5)" }, 0.02)
      .set(part("window"), { visibility: "hidden" });
  },
};
