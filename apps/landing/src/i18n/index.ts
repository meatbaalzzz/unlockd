import type { Lang } from "../config";
import { en, type Copy } from "./en";
import { es } from "./es";

export const COPY: Readonly<Record<Lang, Copy>> = { en, es };
export type { Copy };

const base = import.meta.env.BASE_URL.replace(/\/$/, "");

export const home = (lang: Lang): string => (lang === "en" ? `${base}/` : `${base}/${lang}/`);
export const asset = (path: string): string => `${base}/${path}`;
