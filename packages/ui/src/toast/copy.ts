import type { Lang, Toast, ToastTheme } from "../types";

interface ToastCopy {
  achievement: string;
  mastery: string;
  connected: string;
  point: string;
  points: string;
}

const COPY: Record<Lang, ToastCopy> = {
  en: {
    achievement: "Achievement unlocked",
    mastery: "Set completed",
    connected: "Connected",
    point: "point",
    points: "points",
  },
  es: {
    achievement: "Logro desbloqueado",
    mastery: "Set completado",
    connected: "Conectado",
    point: "punto",
    points: "puntos",
  },
};

export function kindLabel(toast: Toast, lang: Lang): string {
  return COPY[lang][toast.kind];
}

export function pointsUnit(points: number, lang: Lang): string {
  return points === 1 ? COPY[lang].point : COPY[lang].points;
}

/** One sentence for screen readers, whatever the theme draws. */
export function toastSentence(toast: Toast, lang: Lang): string {
  const parts = [kindLabel(toast, lang), toast.title, toast.description];
  if (toast.points) parts.push(`${toast.points} ${pointsUnit(toast.points, lang)}`);
  return parts
    .map((part) => part.trim().replace(/\.$/, ""))
    .filter((part, i, all) => part && part !== all[i - 1])
    .join(". ");
}

export interface ThemeInfo {
  readonly label: string;
  readonly note: Readonly<Record<Lang, string>>;
}

/** Names and one-line descriptions for the theme pickers. */
export const THEME_INFO: Readonly<Record<ToastTheme, ThemeInfo>> = {
  unlockd: {
    label: "Unlockd",
    note: { en: "Ours. The badge fills with colour.", es: "El nuestro. La insignia se llena de color." },
  },
  trophy: {
    label: "Living room '08",
    note: { en: "A thin pill that opens from the icon.", es: "Una píldora fina que se abre desde el icono." },
  },
  super16: {
    label: "Super 16",
    note: { en: "A blue window that types itself out.", es: "Una ventana azul que escribe letra a letra." },
  },
  dmg: {
    label: "Pocket",
    note: { en: "Four shades of green and nothing else.", es: "Cuatro tonos de verde y nada más." },
  },
  cart64: {
    label: "Cartridge",
    note: { en: "Drops in and clicks into the slot.", es: "Cae y encaja en la ranura." },
  },
  arcade: {
    label: "Arcade",
    note: { en: "The tube warms up, the text blinks.", es: "El tubo se enciende, el texto parpadea." },
  },
};
