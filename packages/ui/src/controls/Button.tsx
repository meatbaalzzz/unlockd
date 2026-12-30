import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import type { Side } from "../motion/gestures";
import { Tooltip } from "./Tooltip";
import "./controls.css";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
export type ControlSize = "sm" | "md" | "lg";

interface Look {
  /** One primary per view. */
  variant?: ButtonVariant;
  size?: ControlSize;
  icon?: ReactNode;
  /** Keeps focus and width, ignores clicks, and says it is busy. */
  busy?: boolean;
}

type AsButton = Look & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement>; href?: undefined };
type AsLink = Look & AnchorHTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement>; href: string };
export type ButtonProps = AsButton | AsLink;

export function Button({
  variant = "secondary", size = "md", icon, busy = false, className, children, ...rest
}: ButtonProps) {
  const shared = {
    className: className ? `u-button ${className}` : "u-button",
    "data-variant": variant,
    "data-size": size,
    "aria-busy": busy || undefined,
  };
  const content = (
    <>
      {icon}
      <span className="u-button__label">{children}</span>
    </>
  );
  if (rest.href !== undefined) return <a {...(rest as AsLink)} {...shared}>{content}</a>;
  const { onClick, type = "button", ...button } = rest as AsButton;
  return (
    <button
      {...button}
      {...shared}
      type={type}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {content}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> {
  ref?: Ref<HTMLButtonElement>;
  /** Required: an icon has no name of its own. Also shown as a tooltip. */
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: ControlSize;
  /** Where its tooltip goes. */
  side?: Side;
}

export function IconButton({
  label, icon, variant = "quiet", size = "md", side = "top", className, type = "button", ...rest
}: IconButtonProps) {
  const button = (
    <button
      {...rest}
      type={type}
      aria-label={label}
      className={className ? `u-button u-button--icon ${className}` : "u-button u-button--icon"}
      data-variant={variant}
      data-size={size}
    >
      {icon}
    </button>
  );
  // A title of its own means it already says something else.
  return rest.title === undefined ? <Tooltip label={label} side={side} naming>{button}</Tooltip> : button;
}
