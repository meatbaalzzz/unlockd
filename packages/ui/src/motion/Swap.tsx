import { useRef, useState, type ReactNode } from "react";
import { fade, slip, type Side } from "./gestures";
import { useLayout } from "./layout";
import "./motion.css";

export interface SwapProps {
  /** What is showing. Content is replaced with a gesture when this changes, and updated in place when it does not. */
  id: string | number;
  /** The side the new content comes from: slips. Without it, fades. */
  from?: Side | null | undefined;
  className?: string;
  children?: ReactNode;
}

/**
 * Replaces content without a jump. The new content is there at once, so nothing waits; the old one
 * fades over it, inert, and coming back to it in the middle just turns it around.
 */
export function Swap({ id, from = null, className, children }: SwapProps) {
  const [shown, setShown] = useState(id);
  const [leaving, setLeaving] = useState<{ id: string | number; node: ReactNode } | null>(null);
  const last = useRef<ReactNode>(children);
  const entering = useRef<HTMLDivElement>(null);
  const exiting = useRef<HTMLDivElement>(null);
  const first = useRef(id);

  if (id !== shown) {
    setLeaving({ id: shown, node: last.current });
    setShown(id);
  }

  useLayout(() => {
    last.current = children;
  });

  useLayout(() => {
    if (first.current === id && !leaving) return;
    // Long enough for the old words to thin out before the new ones are read over them.
    const delay = 0.08;
    const enter = from ? slip(entering.current, "in", from, { delay }) : fade(entering.current, "in", { delay });
    const exit = fade(exiting.current, "out", { onDone: () => setLeaving(null) });
    return () => {
      enter.stop();
      exit.stop();
    };
    // `leaving` changes with `id`, and its own end must not restart anything.
  }, [id]);

  return (
    <div className={className ? `u-swap ${className}` : "u-swap"}>
      {leaving && leaving.id !== id ? (
        <div key={leaving.id} ref={exiting} className="u-swap__leaving" inert aria-hidden="true">{leaving.node}</div>
      ) : null}
      <div key={id} ref={entering}>{children}</div>
    </div>
  );
}
