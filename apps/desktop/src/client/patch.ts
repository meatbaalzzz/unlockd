import type { OverlayPatch, Settings, SettingsPatch } from "./types";

/** What the daemon does with a partial `Settings`: it reaches the innermost value. */
export function merge(settings: Settings, patch: SettingsPatch): Settings {
  const { overlay, quiver } = settings;
  return {
    ...settings,
    ...patch,
    overlay: { ...overlay, ...patch.overlay, challenges: { ...overlay.challenges, ...patch.overlay?.challenges } },
    quiver: { ...quiver, ...patch.quiver },
  };
}

function joinOverlay(a: OverlayPatch | undefined, b: OverlayPatch | undefined): OverlayPatch {
  const next: OverlayPatch = { ...a, ...b };
  if (a?.challenges || b?.challenges) next.challenges = { ...a?.challenges, ...b?.challenges };
  return next;
}

/** One patch that does what both would, `b` after `a`. */
export function join(a: SettingsPatch | null, b: SettingsPatch): SettingsPatch {
  const next: SettingsPatch = { ...a, ...b };
  if (a?.overlay || b.overlay) next.overlay = joinOverlay(a?.overlay, b.overlay);
  if (a?.quiver || b.quiver) next.quiver = { ...a?.quiver, ...b.quiver };
  return next;
}
