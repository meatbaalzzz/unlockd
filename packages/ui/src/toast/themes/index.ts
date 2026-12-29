import type { ToastTheme } from "../../types";
import type { ToastThemeModule } from "../theme";
import { arcade } from "./arcade";
import { cart64 } from "./cart64";
import { dmg } from "./dmg";
import { super16 } from "./super16";
import { trophy } from "./trophy";
import { unlockd } from "./unlockd";

export const THEMES: Readonly<Record<ToastTheme, ToastThemeModule>> = {
  unlockd, trophy, super16, dmg, cart64, arcade,
};
