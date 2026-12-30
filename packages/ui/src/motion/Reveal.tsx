import { useRef, type ElementType, type HTMLAttributes } from "react";
import { slip } from "./gestures";
import { useLayout } from "./layout";

/** Lists that have already made their entrance in this run. */
const shown = new Set<string>();

export interface RevealProps extends HTMLAttributes<HTMLElement> {
  /** Names the list. Its entrance plays once per run of the app, the first time it has children. */
  name: string;
  as?: ElementType;
}

/** A list or grid whose first dozen children come in one after another. Adds no elements. */
export function Reveal({ name, as: Tag = "div", ...rest }: RevealProps) {
  const root = useRef<HTMLElement>(null);
  const cut = useRef<(() => void) | null>(null);

  useLayout(() => {
    const items = [...(root.current?.children ?? [])].slice(0, 12);
    if (items.length === 0 || shown.has(name)) return;
    shown.add(name);
    const entrance = slip(items, "in", "bottom", { stagger: 0.1, onDone: () => (cut.current = null) });
    cut.current = () => {
      entrance.stop();
      shown.delete(name);
    };
  });
  useLayout(() => () => cut.current?.(), []);

  return <Tag {...rest} ref={root} />;
}
