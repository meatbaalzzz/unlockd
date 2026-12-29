/** The wire types of docs/IPC.md. */
import type { Corner, Toast, ToastTheme } from "@unlockd/ui";

export type { Corner, Toast, ToastTheme };

export interface Account {
  username: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  softcore_points: number;
}

export type Support = "live" | "ready" | "waiting" | "unsupported" | "unknown";

export interface Rom {
  path: string;
  hash: string | null;
  status: "matched" | "unmatched" | "missing" | "unverified";
}

export interface RaGame {
  game_id: number;
  title: string;
  icon_url: string | null;
}

export type Kind = "recomp" | "decomp" | "port" | "unknown";

export interface Console {
  /** 0 when RetroAchievements has no id for it. */
  id: number;
  name: string;
}

export interface Art {
  capsule: string | null;
  hero: string | null;
  logo: string | null;
}

export interface Game {
  id: string;
  name: string;
  project: string | null;
  kind: Kind;
  console: Console | null;
  source: "quiver" | "manual";
  port_id: string | null;
  executable: string | null;
  runner: "native" | "proton";
  rom: Rom | null;
  ra: RaGame | null;
  support: Support;
  art: Art;
  last_played: number | null;
  /** Seconds. */
  play_time: number;
}

export interface Achievement {
  id: number;
  title: string;
  description: string;
  points: number;
  badge_url: string;
  badge_locked_url: string;
  unlocked: boolean;
  unlocked_at: number | null;
  rarity: number | null;
  type: "progression" | "win" | "missable" | null;
}

export interface AchievementSet {
  ra: RaGame;
  achievements: Achievement[];
  total_points: number;
  earned_points: number;
  unlocked: number;
}

export interface Session {
  id: string;
  game: Game | null;
  port_name: string;
  port_version: string;
  state: "identifying" | "loading" | "active" | "no_set" | "not_logged_in" | "error";
  message: string | null;
  ra: RaGame | null;
  frames: number;
  dropped_frames: number;
  unlocked: number;
  total: number;
  started_at: number;
}

export interface OverlaySettings {
  enabled: boolean;
  position: Corner;
  theme: ToastTheme;
  opacity: number;
  scale: number;
  duration_ms: number;
  sound: boolean;
}

export interface Settings {
  language: "system" | "en" | "es";
  appearance: "system" | "graphite" | "bone";
  overlay: OverlaySettings;
  quiver: { path: string | null; auto_sync: boolean };
  onboarded: boolean;
}

export type SettingsPatch = Partial<Omit<Settings, "overlay" | "quiver">> & {
  overlay?: Partial<OverlaySettings>;
  quiver?: Partial<Settings["quiver"]>;
};

export type ServerState = "online" | "offline" | "unknown";

export interface Status {
  version: string;
  account: Account | null;
  sessions: Session[];
  server: ServerState;
  warnings: string[];
}

export interface QuiverGame {
  id: string;
  name: string;
  project: string | null;
  kind: Kind;
  console: Console | null;
  installed: boolean;
  rom_path: string | null;
  art: Art;
  already_added: boolean;
}

export interface QuiverScan {
  found: boolean;
  path: string | null;
  games: QuiverGame[];
}

export interface Autostart {
  enabled: boolean;
  supported: boolean;
}

export interface NewGame {
  name: string;
  executable?: string;
  rom?: string;
  kind?: Kind;
  console_id?: number;
}

export interface Methods {
  "daemon.status": [void, Status];
  "daemon.shutdown": [void, null];
  "account.login": [{ username: string; password: string }, Account];
  "account.logout": [void, null];
  "library.list": [void, Game[]];
  "library.add": [NewGame, Game];
  "library.link_rom": [{ id: string; path: string }, Game];
  "library.remove": [{ id: string }, null];
  "library.launch": [{ id: string }, null];
  "game.achievements": [{ id: string }, AchievementSet];
  "quiver.detect": [{ path?: string }, QuiverScan];
  "quiver.import": [{ ids: string[] }, Game[]];
  "settings.get": [void, Settings];
  "settings.set": [SettingsPatch, Settings];
  "overlay.preview": [Partial<Toast>, null];
  "autostart.get": [void, Autostart];
  "autostart.set": [{ enabled: boolean }, Autostart];
}

export interface Events {
  "session.started": Session;
  "session.updated": Session;
  "session.ended": Session;
  "achievement.unlocked": { session_id: string; achievement: Achievement; game: Game | null };
  "overlay.toast": Toast;
  "settings.changed": Settings;
  "library.changed": Game[];
  "account.changed": Account | null;
  "server.changed": ServerState;
}

export type DaemonEvent = { [E in keyof Events]: { event: E; data: Events[E] } }[keyof Events];

/** What the native side says about the daemon itself. */
export type Connection =
  | { state: "starting" }
  | { state: "up" }
  | { state: "stopped" }
  | { state: "missing" }
  | { state: "broken"; detail: string };

export type ErrorCode =
  | "bad_request" | "not_found" | "not_logged_in" | "auth_failed" | "network" | "io" | "unsupported"
  /** Ours, not the daemon's: nobody answered. */
  | "daemon_down";
