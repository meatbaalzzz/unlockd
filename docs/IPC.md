# Daemon IPC, version 1

Unix socket `$UNLOCKD_RUNTIME_DIR/daemon.sock`, else `$XDG_RUNTIME_DIR/unlockd/daemon.sock`
(mode `0600`). One JSON object per line.

- Request: `{"id": 1, "method": "library.list", "params": {}}`
- Reply: `{"id": 1, "result": ...}` or `{"id": 1, "error": {"code": "not_found", "message": "..."}}`
- After `events.subscribe`, the same connection also receives `{"event": "...", "data": ...}`.

Error codes: `bad_request`, `not_found`, `not_logged_in`, `auth_failed`, `network`, `io`, `unsupported`.

## Types

```ts
type Account = { username: string; display_name: string; avatar_url: string | null; points: number; softcore_points: number };
type Support =
  | "live"         // a port is connected right now
  | "ready"        // this port has connected before
  | "waiting"      // RetroAchievements covers the console, the port does not speak the contract yet
  | "unsupported"  // RetroAchievements has no sets for this console
  | "unknown";     // the console is not known
type Rom = { path: string; hash: string | null; status: "matched" | "unmatched" | "missing" | "unverified" };
type RaGame = { game_id: number; title: string; icon_url: string | null };
type Game = {
  id: string; name: string; project: string | null;
  kind: "recomp" | "decomp" | "port" | "unknown";
  console: { id: number; name: string } | null;     // id 0: RetroAchievements has no id for it
  source: "quiver" | "manual";
  port_id: string | null;
  executable: string | null; runner: "native" | "proton";
  rom: Rom | null; ra: RaGame | null; support: Support;
  art: { capsule: string | null; hero: string | null; logo: string | null };
  last_played: number | null; play_time: number;      // ms since epoch, seconds
};
type Achievement = { id: number; title: string; description: string; points: number; badge_url: string;
  badge_locked_url: string; unlocked: boolean; unlocked_at: number | null; rarity: number | null; type: "progression" | "win" | "missable" | null };
type AchievementSet = { ra: RaGame; achievements: Achievement[]; total_points: number; earned_points: number; unlocked: number };
type Session = { id: string; game: Game | null; port_name: string; port_version: string;
  state: "identifying" | "loading" | "active" | "no_set" | "not_logged_in" | "error"; message: string | null;
  ra: RaGame | null; frames: number; dropped_frames: number; unlocked: number; total: number; started_at: number };
type Corner = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
type ToastTheme = "unlockd" | "trophy" | "super16" | "dmg" | "cart64" | "arcade";
type Settings = { language: "system" | "en" | "es"; appearance: "system" | "graphite" | "bone";
  overlay: { enabled: boolean; position: Corner; theme: ToastTheme; opacity: number /* 0.3..1 */; scale: number /* 0.75..1.5 */; duration_ms: number /* 2000..10000 */; sound: boolean };
  quiver: { path: string | null; auto_sync: boolean }; onboarded: boolean };
type Status = { version: string; account: Account | null; sessions: Session[]; server: "online" | "offline" | "unknown"; warnings: string[] };
type QuiverGame = { id: string; name: string; project: string | null; kind: Game["kind"]; console: Game["console"]; installed: boolean; rom_path: string | null; art: Game["art"]; already_added: boolean };
type Toast = { kind: "achievement" | "mastery" | "connected"; title: string; description: string; points: number | null; badge_url: string | null; game: string | null };
```

## Methods

| Method | Params | Result |
|---|---|---|
| `daemon.status` | | `Status` |
| `daemon.shutdown` | | `null` |
| `account.login` | `{username, password}` | `Account` |
| `account.logout` | | `null` |
| `library.list` | | `Game[]` |
| `library.add` | `{name, executable?, rom?, kind?, console_id?}` | `Game` |
| `library.link_rom` | `{id, path}` | `Game` |
| `library.remove` | `{id}` | `null`. Unlinks only; never touches the game's files |
| `library.launch` | `{id}` | `null`. Native executables only, else `unsupported` |
| `game.achievements` | `{id}` | `AchievementSet` |
| `quiver.detect` | `{path?}` | `{found, path, games: QuiverGame[]}` |
| `quiver.import` | `{ids}` | `Game[]` |
| `settings.get` / `settings.set` | / partial `Settings` | `Settings` |
| `overlay.preview` | `Partial<Toast>` | `null`. Emits `overlay.toast` |
| `autostart.get` / `autostart.set` | / `{enabled}` | `{enabled, supported}` |
| `events.subscribe` | | `null` |

## Events

`session.started`, `session.updated` (at once for state and unlocks, at most 1/s for frame counters), `session.ended` carry a `Session`.
`achievement.unlocked` carries `{session_id, achievement, game}`. `overlay.toast` carries a
`Toast` and is the only event the overlay renders. `settings.changed`, `library.changed`,
`account.changed` and `server.changed` carry the new value.

Achievement logic (trigger definitions) never appears in any message.
