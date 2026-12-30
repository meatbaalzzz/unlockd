import { getCollection, type CollectionEntry } from "astro:content";
import type { Lang } from "./config";

/** The guides in reading order. A new one needs a file per language and a place here. */
export const GROUPS = [
  { id: "start", slugs: ["install", "first-steps", "games", "notifications"] },
  { id: "more", slugs: ["command-line", "troubleshooting", "privacy"] },
  { id: "ports", slugs: ["add-support"] },
] as const;

const ORDER: readonly string[] = GROUPS.flatMap((group) => group.slugs);

export type Guide = CollectionEntry<"docs">;
/** Astro drops `index` from the end of an id. */
export const slugOf = (guide: Guide): string => guide.id.split("/")[1] ?? "index";

/** The index first, then every guide of a language. Fails the build if one has no place. */
export async function guides(lang: Lang): Promise<Guide[]> {
  const all = await getCollection("docs", ({ id }) => id.split("/")[0] === lang);
  const sorted = ["index", ...ORDER].map((slug) => {
    const guide = all.find((g) => slugOf(g) === slug);
    if (!guide) throw new Error(`src/docs/${lang}/${slug}.md is missing`);
    return guide;
  });
  const lost = all.find((g) => !sorted.includes(g));
  if (lost) throw new Error(`src/docs/${lost.id}.md is not in GROUPS (src/docs.ts)`);
  return sorted;
}

export async function guidePaths(lang: Lang) {
  const [, ...rest] = await guides(lang);
  return rest.map((guide) => ({ params: { slug: slugOf(guide) }, props: { guide } }));
}
