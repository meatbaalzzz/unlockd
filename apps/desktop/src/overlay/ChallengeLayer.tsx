import { ChallengeTray, parseCorner, prefersReducedMotion } from "@unlockd/ui";
import { gsap } from "gsap";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Challenge, Settings } from "../client/types";
import { resolveLang } from "../i18n";
import { MARGIN, visible, type ChallengesHost, type ToastArea } from "./host";

/** Between a notification and the challenges that made room for it. */
const GAP = 12;

/** The challenges in progress, in their own corner, for as long as they last. */
export function ChallengeLayer({ host }: { host: ChallengesHost }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [challenges, setChallenges] = useState<readonly Challenge[]>([]);
  const [area, setArea] = useState<ToastArea | null>(null);
  /** What the tray has: the news, once the window has room for them. */
  const [shown, setShown] = useState<readonly Challenge[]>([]);
  const probe = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  /** The window only grows until it is hidden, so that nothing that is leaving is cut. */
  const size = useRef({ width: 0, height: 0 });
  const waiting = useRef(false);

  useEffect(() => {
    void host.listen({ settings: setSettings, challenges: setChallenges, toastArea: setArea }).then(() => host.ready());
  }, [host]);

  const own = settings?.overlay.challenges;
  const wanted = own?.enabled ? challenges : [];
  waiting.current = wanted.length > 0;
  const { edge, align } = parseCorner(own?.position ?? "bottom-right");
  const aside = area && area.position === own?.position ? area.height - 2 * MARGIN + GAP : 0;
  const looks = settings && own ? {
    theme: own.theme ?? settings.overlay.theme, detail: own.detail, opacity: own.opacity, scale: own.scale, edge, align,
    lang: resolveLang(settings.language),
  } : null;
  const key = JSON.stringify([wanted, looks]);

  useLayoutEffect(() => {
    if (!own || !probe.current) return;
    if (wanted.length === 0) return setShown([]);
    let current = true;
    const box = probe.current.firstElementChild!.getBoundingClientRect();
    const { width, height } = size.current;
    size.current = {
      width: Math.max(width, Math.ceil(box.width) + 2 * MARGIN),
      height: Math.max(height, Math.ceil(box.height) + 2 * MARGIN + aside),
    };
    const next = size.current;
    void host.show(next.width, next.height, own.position).then(() => visible(next.width, next.height)).then(() => {
      if (!current) return;
      setShown(wanted);
      gsap.to(tray.current, {
        y: edge === "top" ? aside : -aside, duration: prefersReducedMotion() ? 0 : 0.28, ease: "power3.out", overwrite: true,
      });
    });
    return () => {
      current = false;
    };
  }, [host, key, aside]);

  if (!looks || !own) return null;
  return (
    <>
      <div ref={probe} className="probes" aria-hidden="true"><ChallengeTray {...looks} challenges={wanted} still /></div>
      <div key={own.position} ref={tray} className="tray" data-edge={edge} data-align={align} style={{ ["--margin" as string]: `${MARGIN}px` }}>
        <ChallengeTray
          {...looks}
          challenges={shown}
          onEmpty={() => {
            if (waiting.current) return;
            size.current = { width: 0, height: 0 };
            host.hide();
          }}
        />
      </div>
    </>
  );
}
