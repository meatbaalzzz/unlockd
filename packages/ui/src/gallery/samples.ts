import { BADGES, getBadge, type BadgeId } from "../badges/data";
import { toDataUri } from "../badges/pixels";
import type { Lang, Toast, ToastKind } from "../types";

export function badgeToast(id: BadgeId, lang: Lang, kind: ToastKind = "achievement"): Toast {
  const badge = getBadge(id);
  return { kind, ...badge[lang], points: badge.points, badge_url: toDataUri(badge), game: null };
}

export const SAMPLES = ["short", "long", "no-badge", "mastery", "connected"] as const;
export type Sample = (typeof SAMPLES)[number];

export function sampleToast(sample: Sample, lang: Lang, index = 0): Toast {
  switch (sample) {
    case "short":
      return badgeToast((BADGES[index % BADGES.length] ?? BADGES[0]!).id, lang);
    case "long":
      return {
        kind: "achievement",
        title: "The Unreasonably Long Road to the Castle at the End of the Seventh World, Part II",
        description:
          "Finish world 7 without taking damage, using a continue, entering a warp zone, or picking up any item that a reasonable person would describe as helpful",
        points: 100,
        badge_url: badgeToast("broken-bridge", lang).badge_url,
        game: null,
      };
    case "no-badge":
      return { ...badgeToast("small-key", lang), badge_url: null };
    case "mastery":
      return { ...badgeToast("nothing-left", lang, "mastery"), points: null };
    case "connected":
      return {
        kind: "connected",
        title: lang === "es" ? "Conectado" : "Connected",
        description: lang === "es" ? "12 de 96 logros" : "12 of 96 achievements",
        points: null,
        badge_url: null,
        game: null,
      };
  }
}
