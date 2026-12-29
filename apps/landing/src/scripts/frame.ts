import { AT, onFrame } from "../level/ram";

const section = document.querySelector<HTMLElement>("[data-journey]");

/** The dump shows whatever the level at the top wrote last. */
function mirror(root: HTMLElement): void {
  const cells = [...root.querySelectorAll<HTMLElement>("[data-byte]")];
  const counters = root.querySelectorAll<HTMLElement>("[data-frame]");
  const shown = cells.map((cell) => cell.textContent ?? "");
  const now = new Uint8Array(cells.length);
  let queued = false;
  const paint = () => {
    queued = false;
    cells.forEach((cell, i) => {
      const text = (now[i] ?? 0).toString(16).padStart(2, "0");
      if (shown[i] === text) return;
      shown[i] = text;
      cell.textContent = text;
    });
    const frame = (now[AT.frame] ?? 0) | ((now[AT.frame + 1] ?? 0) << 8);
    for (const counter of counters) counter.textContent = String(frame);
  };
  onFrame((ram) => {
    now.set(ram);
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  });
}

/** One frame rides the rail as you read. The page scrolls as it always does. */
async function travel(root: HTMLElement): Promise<void> {
  const [{ unlockTimeline }, { gsap }, { ScrollTrigger }] = await Promise.all([
    import("@unlockd/ui"),
    import("gsap"),
    import("gsap/ScrollTrigger"),
  ]);
  gsap.registerPlugin(ScrollTrigger);
  gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
    const rail = root.querySelector<HTMLElement>("[data-rail]");
    const packet = root.querySelector<HTMLElement>("[data-packet]");
    const stops = [...root.querySelectorAll<HTMLElement>("[data-stop]")];
    if (!rail || !packet) return;

    gsap.fromTo(packet, { y: 0 }, {
      y: () => rail.offsetHeight - packet.offsetHeight,
      ease: "none",
      scrollTrigger: { trigger: rail, start: "top 62%", end: "bottom 62%", scrub: true, invalidateOnRefresh: true },
    });
    gsap.fromTo("[data-rail-fill]", { scaleY: 0 }, {
      scaleY: 1,
      ease: "none",
      scrollTrigger: { trigger: rail, start: "top 62%", end: "bottom 62%", scrub: true },
    });

    for (const stop of stops) {
      stop.dataset["on"] = "false";
      const badge = stop.querySelector('[data-unlock="colour"]')?.parentElement;
      const tl = badge ? unlockTimeline(badge).pause(0) : null;
      const set = (on: boolean) => {
        stop.dataset["on"] = String(on);
        if (!tl) return;
        if (on) tl.restart();
        else tl.pause(0);
      };
      ScrollTrigger.create({
        trigger: stop.querySelector("[data-node]") ?? stop,
        start: "center 62%",
        onEnter: () => set(true),
        onLeaveBack: () => set(false),
      });
    }
    return () => { for (const stop of stops) delete stop.dataset["on"]; };
  });
}

if (section) {
  mirror(section);
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    void travel(section);
  }, { rootMargin: "400px 0px" });
  observer.observe(section);
}
