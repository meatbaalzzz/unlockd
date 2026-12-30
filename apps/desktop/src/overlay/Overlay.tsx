import { cueLength, ToastStage, UnlockToast, type ToastStageHandle } from "@unlockd/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Settings, Toast } from "../client/types";
import { resolveLang } from "../i18n";
import { MARGIN, visible, type Host } from "./host";

/** Seconds the game stays down after the sound has died away. */
const AFTER = 0.25;

export function Overlay({ host }: { host: Host }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  /** Every toast since the window was last hidden. Measured together, so the window only grows. */
  const [batch, setBatch] = useState<readonly Toast[]>([]);
  const arrived = useRef(0);
  const pushed = useRef(0);
  const probes = useRef<HTMLDivElement>(null);
  const stage = useRef<ToastStageHandle>(null);

  useEffect(() => {
    void host.listen({
      settings: setSettings,
      toast: (toast) => {
        arrived.current += 1;
        setBatch((all) => [...all, toast]);
      },
    }).then(() => host.ready());
  }, [host]);

  const overlay = settings?.overlay;
  const lang = resolveLang(settings?.language ?? "system");

  useLayoutEffect(() => {
    if (!overlay || batch.length === 0 || !probes.current) return;
    let current = true;
    let width = 0;
    let height = 0;
    for (const probe of probes.current.querySelectorAll(".ut")) {
      const box = probe.getBoundingClientRect();
      width = Math.max(width, Math.ceil(box.width) + 2 * MARGIN);
      height = Math.max(height, Math.ceil(box.height) + 2 * MARGIN);
    }
    void host.show(width, height, overlay.position).then(() => visible(width)).then(() => {
      if (!current) return;
      for (const toast of batch.slice(pushed.current)) stage.current?.push(toast);
      pushed.current = batch.length;
    });
    return () => {
      current = false;
    };
  }, [host, batch, overlay, lang]);

  if (!overlay) return null;
  return (
    <>
      <div ref={probes} className="probes" aria-hidden="true">
        {batch.map((toast, i) => (
          <UnlockToast key={i} theme={overlay.theme} toast={toast} scale={overlay.scale} lang={lang} decorative />
        ))}
      </div>
      <ToastStage
        ref={stage}
        viewport
        position={overlay.position}
        theme={overlay.theme}
        opacity={overlay.opacity}
        scale={overlay.scale}
        durationMs={overlay.duration_ms}
        sound={overlay.sound}
        volume={overlay.volume}
        lang={lang}
        margin={MARGIN}
        onStart={() => {
          if (overlay.sound && overlay.volume > 0) host.sounding((cueLength(overlay.theme) + AFTER) * 1000);
        }}
        onActiveChange={(active) => {
          // Something may be on its way to the stage: then the window stays.
          if (active || pushed.current < arrived.current) return;
          pushed.current = 0;
          arrived.current = 0;
          setBatch([]);
          host.hide();
        }}
      />
    </>
  );
}
