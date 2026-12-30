import {
  cloneElement, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactElement, type ReactNode,
} from "react";
import { pop, type Side } from "../motion/gestures";
import { useLayout } from "../motion/layout";
import "./controls.css";

const DELAY = 450;
const GAP = 8;
/** Moving along a row of controls, the second tooltip does not wait like the first. */
let lastHidden = -Infinity;

interface Hooks {
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  "aria-describedby"?: string | undefined;
}

export interface TooltipProps {
  /** A few words. Never the only place where something important is said. */
  label: ReactNode;
  side?: Side;
  /** The label is already the control's accessible name, so it is not read twice. */
  naming?: boolean;
  /** Off without unmounting, for a rail that only needs it when folded. */
  disabled?: boolean;
  /** One element that takes DOM events, such as a button. */
  children: ReactElement;
}

/** Words for a control, on hover and on keyboard focus. Adds nothing to the page while hidden. */
export function Tooltip({ label, side = "top", naming = false, disabled = false, children }: TooltipProps) {
  const id = useId();
  const bubble = useRef<HTMLSpanElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const [present, setPresent] = useState(false);
  if (open && !present) setPresent(true);
  if (disabled && open) setOpen(false);

  const show = (element: HTMLElement, delay: number) => {
    if (disabled) return;
    anchor.current = element;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (open) lastHidden = performance.now();
    setOpen(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  useLayout(() => {
    const element = bubble.current;
    if (!element || !anchor.current || !present) return;
    if (!open) {
      const gesture = pop(element, "out", { onDone: () => setPresent(false) });
      return () => gesture.stop();
    }
    // The top layer, so that no dialog, rail or scroller cuts it.
    if (element.showPopover && !element.matches(":popover-open")) element.showPopover();
    place(element, anchor.current, side);
    const gesture = pop(element, "in");
    const away = () => setOpen(false);
    addEventListener("scroll", away, { capture: true, passive: true });
    addEventListener("blur", away);
    return () => {
      gesture.stop();
      removeEventListener("scroll", away, { capture: true });
      removeEventListener("blur", away);
    };
  }, [open, present, side]);
  // Other words may need another place, but not another entrance.
  useLayout(() => {
    if (open && present && bubble.current && anchor.current) place(bubble.current, anchor.current, side);
  }, [open, present, side, label]);

  const child = children as ReactElement<Hooks>;
  const own = child.props;
  return (
    <>
      {cloneElement(child, {
        onPointerEnter: (event) => {
          own.onPointerEnter?.(event);
          if (event.pointerType !== "touch") show(event.currentTarget, performance.now() - lastHidden < 300 ? 0 : DELAY);
        },
        onPointerLeave: (event) => {
          own.onPointerLeave?.(event);
          hide();
        },
        onPointerDown: (event) => {
          own.onPointerDown?.(event);
          hide();
        },
        onFocus: (event) => {
          own.onFocus?.(event);
          if (event.target.matches(":focus-visible")) show(event.currentTarget, 0);
        },
        onBlur: (event) => {
          own.onBlur?.(event);
          hide();
        },
        onKeyDown: (event) => {
          own.onKeyDown?.(event);
          if (event.key === "Escape") hide();
        },
        ...(naming || !open ? {} : { "aria-describedby": [own["aria-describedby"], id].filter(Boolean).join(" ") }),
      })}
      {present ? (
        <span ref={bubble} id={id} role="tooltip" aria-hidden={naming || undefined} popover="manual" className="u-tooltip">{label}</span>
      ) : null}
    </>
  );
}

function place(element: HTMLElement, anchor: HTMLElement, side: Side): void {
  const a = anchor.getBoundingClientRect();
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const room = { top: a.top, bottom: innerHeight - a.bottom, left: a.left, right: innerWidth - a.right };
  const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
  const upright = side === "top" || side === "bottom";
  const need = (upright ? height : width) + GAP;
  const at = room[side] < need && room[opposite[side]] >= need ? opposite[side] : side;
  const clamp = (value: number, max: number) => Math.round(Math.max(GAP, Math.min(value, max - GAP)));
  const left = upright ? clamp(a.left + (a.width - width) / 2, innerWidth - width) : at === "left" ? a.left - width - GAP : a.right + GAP;
  const top = upright ? (at === "top" ? a.top - height - GAP : a.bottom + GAP) : clamp(a.top + (a.height - height) / 2, innerHeight - height);
  Object.assign(element.style, {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    transformOrigin: `${a.left + a.width / 2 - left}px ${a.top + a.height / 2 - top}px`,
  });
}
