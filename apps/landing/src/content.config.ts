import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

/** One Markdown file per guide and language: `en/games.md` and `es/games.md`. */
export const collections = {
  docs: defineCollection({
    loader: glob({ pattern: "{en,es}/*.md", base: "./src/docs" }),
    schema: z.object({ title: z.string(), description: z.string() }),
  }),
};
