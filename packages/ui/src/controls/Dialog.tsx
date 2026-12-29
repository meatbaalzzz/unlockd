import { gsap } from "gsap";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { withMotion } from "../motion/motion";
import { IconButton } from "./Button";
import { Icon } from "./Icon";
import "./controls.css";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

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
   * Runs before the first painted frame, with the dialog laid out. The place for
   * `travel(cover, panel.querySelector("[data-cover]"))`.
   */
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
  dismissible = true, onOpened, children, className,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const opened = useRef(onOpened);
  opened.current = onOpened;
  const pressedOutside = useRef(false);
  const heading = useId();
  // Content stays mounted until the exit has played.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  useIsomorphicLayoutEffect(() => {
    const host = dialog.current;
    const box = panel.current;
    if (!host || !box || !present) return;

    if (open) {
      if (!host.open) {
        host.showModal();
        const first = box.querySelector<HTMLElement>("[autofocus], [data-autofocus]") ?? box;
        first.focus({ preventScroll: true });
        opened.current?.(box);
      }
      const media = withMotion(null, (reduced) => {
        gsap.fromTo(scrim.current, { opacity: 0 }, { opacity: 1, duration: reduced ? 0.12 : 0.18, ease: "none" });
        gsap.fromTo(
          box,
          { opacity: 0, y: reduced ? 0 : 12 },
          { opacity: 1, y: 0, duration: reduced ? 0.12 : 0.24, ease: "power2.out", clearProps: "transform" },
        );
      });
      return () => media.revert();
    }

    const finish = () => {
      host.close();
      setPresent(false);
    };
    const media = withMotion(null, (reduced) => {
      gsap.to(scrim.current, { opacity: 0, duration: reduced ? 0.12 : 0.18, ease: "none" });
      gsap.to(box, {
        opacity: 0, y: reduced ? 0 : 8, duration: reduced ? 0.12 : 0.18, ease: "power2.in", onComplete: finish,
      });
    });
    return () => media.revert();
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
                <h2 id={heading} className={hideTitle ? "u-visually-hidden" : "u-dialog__title"}>{title}</h2>
                {dismissible ? (
                  <IconButton label={closeLabel} icon={<Icon name="close" />} onClick={onClose} />
                ) : null}
              </header>
              <div className="u-dialog__body">{children}</div>
              {footer ? <footer className="u-dialog__footer">{footer}</footer> : null}
            </>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
