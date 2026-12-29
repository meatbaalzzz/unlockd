import type { CSSProperties, HTMLAttributes, SVGProps } from "react";
import { PixelSvg } from "../badges/PixelSvg";
import { MARK } from "./mark";
import "./brand.css";

export type LedState = "standby" | "live" | "offline";

export interface LedProps extends HTMLAttributes<HTMLSpanElement> {
  state: LedState;
  /** Give it one unless the state is written next to it: colour alone is not enough. */
  label?: string;
}

/** The power light. Amber on standby, green with a live game, dark when the daemon is away. */
export function Led({ state, label, className, ...rest }: LedProps) {
  return (
    <span
      {...rest}
      className={className ? `u-led ${className}` : "u-led"}
      data-state={state}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

export interface LogoMarkProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  size?: number | string;
}

/** The badge square with its LED. Fixed colours in both appearances. */
export function LogoMark({ size = 32, className, ...rest }: LogoMarkProps) {
  return (
    <PixelSvg
      art={MARK}
      width={size}
      height={size}
      className={className ? `u-logo ${className}` : "u-logo"}
      {...rest}
    />
  );
}

// "Unlockd" in Archivo 800, width 125, tracked in by 12 units. Outlined so it never waits for a font.
const LETTERS =
  "M19.4 30.5Q13.9 30.5 10.4 28.9Q6.8 27.3 5 24.3Q3.3 21.3 3.3 17.1V2.5H11.4V16.7Q11.4 20.4 13.5 22.4Q15.6 24.4 19.4 24.4Q23.2 24.4 25.2 22.4Q27.3 20.4 27.3 16.7V2.5H35.5V17.1Q35.5 21.3 33.7 24.3Q32 27.3 28.4 28.9Q24.8 30.5 19.4 30.5ZM40.8 30V8.9H46.8L47.3 12.4H47.7Q48.8 10.9 50.3 10.1Q51.7 9.2 53.4 8.8Q55.1 8.4 56.7 8.4Q59.8 8.4 61.8 9.4Q63.9 10.4 64.9 12.3Q65.9 14.3 65.9 17.3V30H58.5V18.3Q58.5 17.2 58.2 16.4Q57.9 15.5 57.4 15Q56.8 14.5 55.9 14.2Q55.1 13.9 54 13.9Q52.4 13.9 51.1 14.6Q49.8 15.2 49 16.4Q48.2 17.5 48.2 19V30ZM70.6 30V1H78V30ZM95.7 30.5Q91.5 30.5 88.4 29.3Q85.2 28 83.5 25.6Q81.8 23.1 81.8 19.4Q81.8 15.7 83.5 13.3Q85.2 10.8 88.4 9.6Q91.5 8.4 95.7 8.4Q99.9 8.4 103 9.6Q106.2 10.8 107.9 13.3Q109.6 15.7 109.6 19.4Q109.6 23.1 107.9 25.6Q106.2 28 103 29.3Q99.9 30.5 95.7 30.5ZM95.7 25.5Q97.8 25.5 99.2 24.8Q100.6 24 101.3 22.8Q102 21.5 102 19.8V19Q102 17.4 101.3 16.1Q100.6 14.8 99.2 14.1Q97.8 13.4 95.7 13.4Q93.6 13.4 92.2 14.1Q90.8 14.8 90.1 16.1Q89.4 17.4 89.4 19V19.8Q89.4 21.5 90.1 22.8Q90.8 24 92.2 24.8Q93.6 25.5 95.7 25.5ZM126.5 30.5Q122.3 30.5 119.2 29.3Q116.1 28 114.3 25.6Q112.6 23.1 112.6 19.4Q112.6 15.7 114.3 13.3Q116.1 10.8 119.2 9.6Q122.3 8.4 126.5 8.4Q129.3 8.4 131.7 9Q134.1 9.5 136 10.6Q137.8 11.8 138.9 13.4Q139.9 15.1 139.9 17.3H132.4Q132.4 16.1 131.6 15.2Q130.8 14.4 129.5 13.9Q128.2 13.4 126.5 13.4Q124.5 13.4 123.1 14.1Q121.6 14.8 121 16.1Q120.3 17.4 120.3 19V19.8Q120.3 21.5 121 22.8Q121.7 24 123.2 24.8Q124.6 25.5 126.8 25.5Q128.5 25.5 129.8 24.9Q131.1 24.4 131.9 23.5Q132.7 22.6 132.7 21.6H139.9Q139.9 23.8 138.8 25.5Q137.8 27.2 136 28.3Q134.2 29.4 131.7 29.9Q129.3 30.5 126.5 30.5ZM143.8 30V1H151.2V17.5L160.8 8.9H169.9L161 17.3L170.1 30H161.5L155.4 21.4L151.2 24.4V30ZM182.8 30.5Q179.6 30.5 177.1 29.3Q174.6 28.1 173.2 25.7Q171.7 23.2 171.7 19.5Q171.7 15.7 173.2 13.2Q174.6 10.8 177.1 9.6Q179.5 8.4 182.7 8.4Q184.1 8.4 185.5 8.7Q186.9 9 188.2 9.7Q189.4 10.3 190.3 11.4H190.6V1H198V30H192.1L191.5 26.7H191.1Q189.6 28.8 187.4 29.6Q185.2 30.5 182.8 30.5ZM185 25Q186.9 25 188.1 24.3Q189.4 23.6 190 22.4Q190.7 21.2 190.7 19.6V19.3Q190.7 18.1 190.3 17.1Q190 16.1 189.2 15.4Q188.5 14.7 187.4 14.3Q186.4 13.9 184.9 13.9Q183.1 13.9 181.8 14.6Q180.5 15.3 179.9 16.4Q179.2 17.6 179.2 19.1V19.8Q179.2 21.3 179.9 22.5Q180.5 23.7 181.8 24.3Q183.1 25 185 25Z";

export interface WordmarkProps extends HTMLAttributes<HTMLSpanElement> {
  /** Height of the mark in pixels, or any CSS length. */
  size?: number | string;
  /** Show the letters without the mark. */
  lettersOnly?: boolean;
}

/** Mark and name. The letters take the current text colour. */
export function Wordmark({ size = 28, lettersOnly = false, className, style, ...rest }: WordmarkProps) {
  const length = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      {...rest}
      role="img"
      aria-label="Unlockd"
      className={className ? `u-wordmark ${className}` : "u-wordmark"}
      style={{ ...style, "--wordmark-size": length } as CSSProperties}
    >
      {lettersOnly ? null : <LogoMark size="1em" />}
      <svg className="u-wordmark__letters" viewBox="2.5 0.5 196 30.5" fill="currentColor" aria-hidden="true">
        <path d={LETTERS} />
      </svg>
    </span>
  );
}
