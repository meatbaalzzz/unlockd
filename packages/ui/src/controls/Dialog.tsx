import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fade, pop } from "../motion/gestures";
import { useLayout } from "../motion/layout";
import { travel } from "../motion/travel";
import { IconButton } from "./Button";
import { Icon } from "./Icon";
import "./controls.css";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  open: boolean;
  /** Asked for by Escape, the close button or a click outside. Set `open` to false in response. */
  onClose: () => void;
  title: string;
  /** For dialogs that draw their own heading. The title still names the dialog. */
  hideTitle?: boolean;
  size?: "sm" | "md" | "lg";
  footer?: ReactNode;
  closeLabel?: string;
  /** False for steps that must be answered: Escape and clicks outside do nothing. */
  dismissible?: boolean;
  /**
   * What was clicked. It travels to the element marked `data-travel` inside the dialog, and back when
   * it closes. Asked again at that moment, so a dialog that moved on can return somewhere else.
   */
  origin?: () => Element | null | undefined;
  /** Runs before the first painted frame, with the dialog laid out. */
  onOpened?: (panel: HTMLElement) => void;
  children?: ReactNode;
  className?: string;
}

/**
 * A modal on the native `<dialog>`: the page behind is inert and focus returns where it was.
 * Focus starts on `[autofocus]` or `[data-autofocus]`, else on the panel itself.
 */
export function Dialog({
  open, onClose, title, hideTitle = false, size = "md", footer, closeLabel = "Close",
  dismissible = true, origin, onOpened, children, className,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const opened = useRef(onOpened);
  opened.current = onOpened;
  const from = useRef(origin);
  if (open) from.current = origin;
  const pressedOutside = useRef(false);
  const heading = useId();
  // Content stays mounted until the exit has played.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  // What it showed while open. Owners usually let go of their selection when they close.
  const last = useRef({ title, footer, children });
  if (open) last.current = { title, footer, children };
  const shown = last.current;

  useLayout(() => {
    const host = dialog.current;
    const box = panel.current;
    if (!host || !box || !present) return;
    // Inside a Swap, what is on its way out is still there.
    const traveller = () => [...box.querySelectorAll("[data-travel]")].find((element) => !element.closest("[inert]")) ?? null;

    if (open) {
      if (!host.open) {
        host.showModal();
        const first = box.querySelector<HTMLElement>("[autofocus], [data-autofocus]") ?? box;
        first.focus({ preventScroll: true });
        opened.current?.(box);
      }
      travel(from.current?.() ?? null, traveller());
      const gestures = [fade(scrim.current, "in"), pop(box, "in")];
      return () => gestures.forEach((gesture) => gesture.stop());
    }

    let current = true;
    let pending = 2;
    const finish = () => {
      if (!current || --pending > 0) return;
      host.close();
      setPresent(false);
    };
    const flight = travel(traveller(), from.current?.() ?? null, 0.22);
    if (flight) void flight.finished.then(finish);
    else pending--;
    const gestures = [fade(scrim.current, "out"), pop(box, "out", { onDone: finish })];
    return () => {
      current = false;
      gestures.forEach((gesture) => gesture.stop());
    };
  }, [open, present]);

  // Unmounting while open must not leave the page inert.
  useEffect(() => {
    const host = dialog.current;
    return () => {
      if (host?.open) host.close();
    };
  }, []);

  const keepFocusInside = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || !panel.current) return;
    const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element.getClientRects().length > 0,
    );
    const first = stops[0];
    const last = stops.at(-1);
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const at = document.activeElement;
    if (event.shiftKey ? at === first || at === panel.current : at === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  return (
    <dialog
      ref={dialog}
      className="u-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onKeyDown={(event) => {
        // Chromium closes a dialog on the second Escape without asking. Handle it here instead.
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          if (dismissible) onClose();
        } else keepFocusInside(event);
      }}
      onPointerDown={(event) => {
        pressedOutside.current = !panel.current?.contains(event.target as Node);
      }}
      onClick={(event) => {
        // Both press and release outside, so dragging a text selection out does not close it.
        if (dismissible && pressedOutside.current && !panel.current?.contains(event.target as Node)) onClose();
      }}
    >
      <div ref={scrim} className="u-dialog__scrim" />
      <div className="u-dialog__scroller">
        <div
          ref={panel}
          tabIndex={-1}
          data-size={size}
          className={className ? `u-dialog__panel ${className}` : "u-dialog__panel"}
        >
          {present ? (
            <>
              <header className={hideTitle ? "u-dialog__header u-dialog__header--bare" : "u-dialog__header"}>
                <h2 id={heading} className={hideTitle ? "u-visually-hidden" : "u-dialog__title"}>{shown.title}</h2>
                {dismissible ? (
                  <IconButton label={closeLabel} icon={<Icon name="close" />} onClick={onClose} />
                ) : null}
              </header>
              <div className="u-dialog__body">{shown.children}</div>
              {shown.footer ? <footer className="u-dialog__footer">{shown.footer}</footer> : null}
            </>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
