import type { SVGProps } from "react";

// 20 by 20, 1.6 stroke, square ends.
const PATHS = {
  library: "M3 3h5v7H3zM12 3h5v7h-5zM3 13h5v4H3zM12 13h5v4h-5z",
  integrations: "M7 2v5M13 2v5M4 7h12v3a6 6 0 0 1-12 0zM10 16v3",
  settings: "M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4",
  search: "M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12.5 12.5 17 17",
  plus: "M10 4v12M4 10h12",
  close: "M5 5l10 10M15 5L5 15",
  check: "M4 10.5l4 4 8-9",
  "chevron-right": "M8 4l6 6-6 6",
  "chevron-left": "M12 4l-6 6 6 6",
  "chevron-down": "M4 8l6 6 6-6",
  folder: "M2.5 16V4h5l2 2.5h8V16z",
  external: "M11 3h6v6M17 3l-8 8M8 4H3v13h13v-5",
  lock: "M4 9h12v8H4zM6.5 9V6.5a3.5 3.5 0 0 1 7 0V9",
  unlocked: "M4 9h12v8H4zM6.5 9V6a3.5 3.5 0 0 1 6.8-1.2",
  list: "M3 5h2M8 5h9M3 10h2M8 10h9M3 15h2M8 15h9",
  grid: "M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z",
  play: "M6 3.5v13l10-6.5z",
  eye: "M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10zM10 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  "eye-off": "M4 6.5C2.400 8.200 1.500 10 1.500 10S4.500 15.500 10 15.500c1.200 0 2.300-.3 3.300-.7M8 4.700c.6-.1 1.300-.2 2-.2 5.500 0 8.500 5.500 8.500 5.500s-.8 1.500-2.300 2.900M3 3l14 14",
  unlink: "M8 6L9.500 4.500a3.900 3.900 0 0 1 5.500 5.500L13.500 11.500M12 14l-1.500 1.500A3.900 3.900 0 0 1 5 10l1.500-1.500M4 4l12 12",
  refresh: "M16.500 8A7 7 0 1 0 17 11.500M17 3v5h-5",
  user: "M10 3a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM3.500 17.500c0-3 2.900-4.500 6.500-4.500s6.500 1.500 6.500 4.500",
  bell: "M4 14.500h12l-1.500-2.500V8.500a4.500 4.500 0 0 0-9 0V12zM8.500 17.500h3",
  globe: "M10 2.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15zM2.500 10h15M10 2.500c-5 4.500-5 10.500 0 15M10 2.500c5 4.500 5 10.500 0 15",
  info: "M10 2.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15zM10 9v5M10 6v1",
  sound: "M3 7.500v5h3l4 3.500V4L6 7.500zM13 7.500a3.500 3.500 0 0 1 0 5M15 5a7 7 0 0 1 0 10",
  appearance: "M10 2.500a7.500 7.500 0 1 0 0 15zM10 2.500a7.500 7.500 0 0 1 0 15",
  profile: "M2.500 4h15v12h-15zM7 7.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zM4.500 13.500c.4-1 1.300-1.500 2.500-1.500s2.100.5 2.500 1.500M12 8.500h3.500M12 11.500h3.500",
  trophy: "M6 3h8v5a4 4 0 0 1-8 0zM6 4.500H3V6a3 3 0 0 0 3 3M14 4.500h3V6a3 3 0 0 1-3 3M10 12v3M6 17h8M7.500 17v-2h5v2",
  rail: "M2.500 4h15v12h-15zM7.500 4v12M13.500 7.500L11 10l2.500 2.500",
  comment: "M3 4h14v10H9.500L6 17v-3H3zM6.500 7.500h7M6.500 10.500h4.500",
  clock: "M10 2.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15zM10 6v4.300l3 1.700",
  sort: "M6 4v12M3 13l3 3 3-3M11.500 5h6M11.500 10h4.500M11.500 15h3",
  star: "M10 2.800l2.200 4.700 5.100.7-3.700 3.500.9 5.100L10 14.300l-4.500 2.500.9-5.100-3.700-3.500 5.100-.7z",
  link: "M8.500 6L10 4.500a3.900 3.900 0 0 1 5.500 5.500L14 11.500M11.500 14L10 15.500A3.900 3.900 0 0 1 4.500 10L6 8.500M8 12l4-4",
  key: "M6.500 9.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM9 10.500L16.500 3M13 6.500l2.500 2.500M15 4.500l2 2",
} as const;

export type IconName = keyof typeof PATHS;
export const ICONS = Object.keys(PATHS) as IconName[];

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number | string;
}

/** Decorative. The control around it carries the label. */
export function Icon({ name, size = 20, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
      style={{ flex: "none", ...rest.style }}
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
