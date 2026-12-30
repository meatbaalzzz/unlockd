import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { ApiError } from "../client/client";
import type { Settings } from "../client/types";
import { en } from "./en";
import { es } from "./es";

export type Lang = "en" | "es";
export type Key = keyof typeof en;
type Plural = readonly [one: string, other: string];
export type Catalogue = { readonly [K in Key]: (typeof en)[K] extends string ? string : Plural };
/** The texts of one part, kept in a folder of its own. */
export type Part<P extends string> = Pick<Catalogue, Extract<Key, `${P}.${string}`>>;

export const CATALOGUES: Record<Lang, Catalogue> = { en, es };

export function resolveLang(setting: Settings["language"], locales: readonly string[] = navigator.languages): Lang {
  if (setting !== "system") return setting;
  for (const locale of locales) {
    const lang = locale.slice(0, 2).toLowerCase();
    if (lang === "en" || lang === "es") return lang;
  }
  return "en";
}

export type Vars = Readonly<Record<string, string | number>>;

export interface I18n {
  lang: Lang;
  t(key: Key, vars?: Vars): string;
  number(value: number): string;
  date(ms: number): string;
  /** Hours past the first one, minutes before. */
  time(seconds: number): string;
  error(error: ApiError): string;
}

export function createI18n(lang: Lang): I18n {
  const catalogue = CATALOGUES[lang];
  const plural = new Intl.PluralRules(lang);
  // Spanish leaves numbers of four digits alone; "always" keeps columns of points readable.
  const numbers = new Intl.NumberFormat(lang, { useGrouping: "always", maximumFractionDigits: 1 });
  const dates = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" });
  const number = (value: number) => numbers.format(value);

  const t = (key: Key, vars: Vars = {}): string => {
    const entry: string | Plural = catalogue[key];
    const text = typeof entry === "string" ? entry : entry[plural.select(Number(vars["n"])) === "one" ? 0 : 1];
    return text.replace(/\{(\w+)\}/g, (hole, name: string) => {
      const value = vars[name];
      return value === undefined ? hole : typeof value === "number" ? number(value) : value;
    });
  };

  return {
    lang,
    t,
    number,
    date: (ms) => dates.format(ms),
    time: (seconds) =>
      seconds >= 3600
        ? t("game.time.hours", { n: seconds >= 36_000 ? Math.round(seconds / 3600) : seconds / 3600 })
        : t("game.time.minutes", { n: Math.max(1, Math.round(seconds / 60)) }),
    error: ({ code, message }) =>
      // A newer daemon may know codes that we do not.
      t(`error.${code}` in catalogue ? `error.${code}` : "error.io", { message: message.replace(/\.$/, "") }),
  };
}

const Context = createContext<I18n>(createI18n("en"));

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => createI18n(lang), [lang]);
  return <Context value={value}>{children}</Context>;
}

export const useI18n = (): I18n => useContext(Context);
