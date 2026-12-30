import { useMemo } from "react";
import { useI18n, type Lang } from "../../i18n";

function create(lang: Lang) {
  const near = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" });
  const full = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" });
  const short = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric" });
  const month = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric" });
  return {
    month: (ms: number) => month.format(ms),
    short: (ms: number) => short.format(ms),
    /** Today, yesterday, or the date without a year that goes without saying. */
    day(ms: number): string {
      const today = new Date().setHours(0, 0, 0, 0);
      const ago = Math.round((new Date(ms).setHours(0, 0, 0, 0) - today) / 86_400_000);
      if (ago === 0 || ago === -1) {
        const word = near.format(ago, "day");
        return word[0]!.toUpperCase() + word.slice(1);
      }
      return (new Date(ms).getFullYear() === new Date().getFullYear() ? day : full).format(ms);
    },
  };
}

export function useDates() {
  const { lang } = useI18n();
  return useMemo(() => create(lang), [lang]);
}
