import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/client/client";
import type { ErrorCode } from "../src/client/types";
import { CATALOGUES, createI18n, resolveLang, type Key } from "../src/i18n";

const { en, es } = CATALOGUES;
const keys = Object.keys(en) as Key[];
const forms = (entry: string | readonly string[]) => (typeof entry === "string" ? [entry] : [...entry]);
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();

function sources(folder: string): string {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => !/^(en|es)\.ts$/.test(entry.name))
    .map((entry) => (entry.isDirectory() ? sources(join(folder, entry.name)) : readFileSync(join(folder, entry.name), "utf8")))
    .join("\n");
}

describe("catalogues", () => {
  it("have the same keys, in the same order", () => {
    expect(Object.keys(es)).toEqual(Object.keys(en));
  });

  it("have the same plurals and the same holes", () => {
    for (const key of keys) {
      const [english, spanish] = [forms(en[key]), forms(es[key])];
      expect(spanish, key).toHaveLength(english.length);
      expect(new Set(spanish.flatMap(holes)), key).toEqual(new Set(english.flatMap(holes)));
    }
  });

  it("are tidy: no gaps, stray spaces, pictures or long dashes", () => {
    for (const text of [...Object.values(en), ...Object.values(es)].flatMap(forms)) {
      expect(text).toMatch(/^\S(.*\S)?$/u);
      expect(text).not.toMatch(/\p{Extended_Pictographic}|—/u);
    }
  });

  it("have nothing the screens do not use", () => {
    const code = sources(join(import.meta.dirname, "../src"));
    // Keys put together in the code: `kind.${kind}`.
    const built = [...code.matchAll(/`((?:[a-z][\w.]*\.)?)\$\{[^}`]+\}([\w.]*)`/gi)]
      .map(([, start, end]) => [start!, end!] as const)
      .filter(([start, end]) => start || end === ".title");
    const unused = keys.filter((key) =>
      !code.includes(`"${key}"`) && !built.some(([start, end]) => key.startsWith(start) && key.endsWith(end) && (start || key.split(".").length === 2)));
    expect(unused).toEqual([]);
  });

  it("speaks to one person in Spanish", () => {
    const formal = Object.values(es).flatMap(forms).filter((text) => /\b(usted|ustedes|su cuenta|vosotros|haga|pulse|elija)\b/i.test(text));
    expect(formal).toEqual([]);
  });
});

describe("resolveLang", () => {
  it("follows the system only when asked", () => {
    expect(resolveLang("es", ["en-GB"])).toBe("es");
    expect(resolveLang("system", ["es-MX", "en"])).toBe("es");
    expect(resolveLang("system", ["ca-ES", "es-ES"])).toBe("es");
    expect(resolveLang("system", ["ja-JP"])).toBe("en");
    expect(resolveLang("system", [])).toBe("en");
  });
});

describe("createI18n", () => {
  it("chooses plurals and formats numbers", () => {
    const i18n = createI18n("en");
    expect(i18n.t("library.count", { n: 1 })).toBe("1 game");
    expect(i18n.t("library.count", { n: 1200 })).toBe("1,200 games");
    expect(createI18n("es").t("library.count", { n: 0 })).toBe("0 juegos");
    expect(createI18n("es").number(3865)).toBe("3.865");
  });

  it("tells time the way people do", () => {
    const { time } = createI18n("en");
    expect(time(20)).toBe("1 min");
    expect(time(46 * 60)).toBe("46 min");
    expect(time(3600 * 2.1)).toBe("2.1 h");
    expect(time(3600 * 21.4)).toBe("21 h");
  });

  it("explains every error, also those of a newer daemon", () => {
    const { error } = createI18n("en");
    const codes: ErrorCode[] = ["auth_failed", "network", "not_logged_in", "not_found", "io", "bad_request", "unsupported", "no_web_key", "daemon_down"];
    for (const code of codes) expect(`error.${code}` in en).toBe(true);
    expect(error(new ApiError("io", "disk full."))).toBe("This computer returned an error. Unlockd says: disk full.");
    expect(error(new ApiError("brand_new" as ErrorCode, "surprise"))).toContain("surprise");
  });
});
