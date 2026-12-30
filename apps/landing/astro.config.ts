import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://meatbaalzzz.github.io",
  base: "/unlockd",
  trailingSlash: "always",
  build: {
    inlineStylesheets: "always",
  },
  markdown: { shikiConfig: { theme: "css-variables" } },
  integrations: [
    react(),
    sitemap({
      filter: (page) => !page.includes("/404"),
      i18n: { defaultLocale: "en", locales: { en: "en", es: "es" } },
    }),
  ],
  i18n: { defaultLocale: "en", locales: ["en", "es"], routing: { prefixDefaultLocale: false } },
});
