import { useLayoutEffect, useRef, type ReactNode } from "react";
import { slip, travel } from "./motion";
import { EntryProvider, useNav } from "./nav";
import type { Entry, Move } from "./routes";

const FROM: Record<Move, { x?: number; y?: number } | null> = {
  none: null, down: { y: 16 }, up: { y: -16 }, in: { x: 16 }, out: { x: -16 },
};

/**
 * The part of the window that changes. Each entry of the history gets its own page: it slips in
 * from its side, finds its scroll where it was, and takes the focus if what had it is gone.
 */
export function Page({ entry, move, title, banner, children }: {
  entry: Entry;
  move: Move;
  title: string;
  banner: ReactNode;
  children: ReactNode;
}) {
  const nav = useNav();
  const main = useRef<HTMLElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const shown = useRef(entry.id);

  useLayoutEffect(() => {
    document.title = `${title} · Unlockd`;
  }, [title]);

  useLayoutEffect(() => {
    const [scroller, page] = [main.current, inside.current];
    if (!scroller || !page || shown.current === entry.id) return;
    shown.current = entry.id;
    scroller.scrollTop = entry.scroll;
    const returning = entry.origin !== null;
    const find = (name: "cover" | "opens", value: string) => page.querySelector<HTMLElement>(`[data-${name}="${CSS.escape(value)}"]`);
    // Before the page moves: the cover has to know where it will rest.
    travel(nav.luggage, find("cover", entry.origin ?? "page"));
    nav.luggage = null;
    const from = FROM[move];
    if (from) slip(page, from);
    const opener = returning ? find("opens", entry.origin!) : null;
    const lost = () => !document.activeElement || document.activeElement === document.body;
    const take = () => (opener ?? page.querySelector<HTMLElement>("h1[tabindex]"))?.focus({ preventScroll: true });
    // Nothing behind a dialog can have the focus until it has closed. What it was opened from is gone.
    const dialog = document.activeElement?.closest("dialog[open]");
    if (dialog) dialog.addEventListener("close", () => page.isConnected && (lost() || dialog.contains(document.activeElement)) && take(), { once: true });
    else if (opener || lost()) take();
  }, [entry, move, nav]);

  return (
    <main className="page" ref={main} tabIndex={-1} onScroll={(event) => {
      if (event.target === event.currentTarget) nav.history.current.scroll = event.currentTarget.scrollTop;
    }}>
      {banner}
      <EntryProvider value={entry}>
        <div key={entry.id} ref={inside} className="page__in">{children}</div>
      </EntryProvider>
    </main>
  );
}
