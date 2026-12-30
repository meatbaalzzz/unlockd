/** The wire types of docs/IPC.md. */
import type { Challenge, ChallengeDetail, Corner, Toast, ToastTheme } from "@unlockd/ui";

export type { Challenge, ChallengeDetail, Corner, Toast, ToastTheme };

export interface Account {
  username: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  softcore_points: number;
  /** A web API key is stored. */
  web_api: boolean;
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
  /** Percentage of players who have it, in any mode. */
  rarity: number | null;
  unlocks: number | null;
  type: "progression" | "win" | "missable" | null;
}

/** What RetroAchievements shows of a game. */
export interface Pictures {
  /** The front of its box, in whatever shape it was sold. */
  boxart_url: string | null;
  /** Its title screen, and a moment of the game. */
  title_url: string | null;
  screenshot_url: string | null;
}

/** Without a web API key there are no pictures. */
export interface AchievementSet extends Pictures {
  ra: RaGame;
  achievements: Achievement[];
  total_points: number;
  earned_points: number;
  unlocked: number;
  players: number | null;
  /** Seconds, casual mode. */
  median_beat: number | null;
  median_complete: number | null;
}

export type Award = "beaten-softcore" | "beaten-hardcore" | "completed" | "mastered";

export interface Profile {
  username: string;
  avatar_url: string | null;
  motto: string;
  member_since: number | null;
  softcore_points: number;
  points: number;
  true_points: number;
  /** Hardcore. RetroAchievements publishes no casual rank. */
  rank: { position: number; of: number } | null;
  last_game: RaGame | null;
  rich_presence: string | null;
}

export interface ProfileGame {
  ra: RaGame;
  console: Console;
  total: number;
  unlocked: number;
  unlocked_hardcore: number;
  last_unlock_at: number | null;
  award: Award | null;
  award_at: number | null;
}

export interface ProfileUnlock {
  achievement: Achievement;
  ra: RaGame;
  console_name: string;
  at: number;
  hardcore: boolean;
}

export interface Unlocks {
  /** Newest first. */
  unlocks: ProfileUnlock[];
  /** Pass it as `before` for older ones. */
  next: number | null;
}

export interface AchievementDetail {
  id: number;
  author: string | null;
  created_at: number | null;
  modified_at: number | null;
  unlocks: number;
  unlocks_hardcore: number;
  players: number;
}

export interface RecentUnlock {
  user: string;
  avatar_url: string;
  at: number;
  hardcore: boolean;
}

/** Someone who has every achievement of a game, in hardcore mode. */
export interface Master {
  user: string;
  avatar_url: string;
  at: number;
}

export interface Comment {
  user: string;
  avatar_url: string;
  at: number;
  text: string;
}

export interface Comments {
  /** Newest first. */
  comments: Comment[];
  total: number;
  /** Pass it as `offset` for older ones. */
  next: number | null;
}

export interface Week {
  achievement: Achievement;
  ra: RaGame;
  console_name: string;
  starts_at: number | null;
}

/** Skips what the daemon remembers. */
export interface Fresh {
  fresh?: boolean;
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
  /** What the player is in the middle of, oldest first. */
  challenges: Challenge[];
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
  /** 0 to 1. */
  volume: number;
  /** Turns the game down while the sound plays. */
  duck: boolean;
  challenges: ChallengeSettings;
}

export interface ChallengeSettings {
  enabled: boolean;
  position: Corner;
  /** Null follows the notification. */
  theme: ToastTheme | null;
  detail: ChallengeDetail;
  opacity: number;
  scale: number;
}

export type OverlayPatch = Partial<Omit<OverlaySettings, "challenges">> & { challenges?: Partial<ChallengeSettings> };

export interface Settings {
  language: "system" | "en" | "es";
  appearance: "system" | "graphite" | "bone";
  overlay: OverlaySettings;
  quiver: { path: string | null; auto_sync: boolean };
  onboarded: boolean;
}

export type SettingsPatch = Partial<Omit<Settings, "overlay" | "quiver">> & {
  overlay?: OverlayPatch;
  quiver?: Partial<Settings["quiver"]>;
};

export type ServerState = "online" | "offline" | "unknown";

export interface Status {
  version: string;
  account: Account | null;
  sessions: Session[];
  server: ServerState;
  warnings: string[];
  /** Other people's comments and unlocks may be shown. One constant in the engine decides. */
  community: boolean;
  /** This system can turn a game down while a sound plays. */
  can_duck: boolean;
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
  "account.set_web_key": [{ key: string | null }, Account];
  "profile.get": [Fresh, Profile];
  "profile.games": [Fresh, ProfileGame[]];
  "profile.unlocks": [Fresh & { before?: number }, Unlocks];
  "ra.set": [Fresh & { game_id: number }, AchievementSet];
  "achievement.detail": [Fresh & { id: number; game_id: number }, AchievementDetail];
  "achievement.recent": [Fresh & { id: number }, RecentUnlock[]];
  "achievement.comments": [Fresh & { id: number; offset?: number }, Comments];
  "ra.comments": [Fresh & { game_id: number; offset?: number }, Comments];
  "ra.masters": [Fresh & { game_id: number }, Master[]];
  "achievement.week": [Fresh, Week | null];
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
  "overlay.preview_challenge": [void, null];
  "autostart.get": [void, Autostart];
  "autostart.set": [{ enabled: boolean }, Autostart];
}

export interface Events {
  "session.started": Session;
  "session.updated": Session;
  "session.ended": Session;
  "achievement.unlocked": { session_id: string; achievement: Achievement; game: Game | null };
  "overlay.toast": Toast;
  "overlay.challenges": Challenge[];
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
  | "no_web_key"
  /** Ours, not the daemon's: nobody answered. */
  | "daemon_down";
