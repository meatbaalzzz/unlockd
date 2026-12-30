# Daemon IPC, version 1

Unix socket `$UNLOCKD_RUNTIME_DIR/daemon.sock`, else `$XDG_RUNTIME_DIR/unlockd/daemon.sock`
(mode `0600`). One JSON object per line.

- Request: `{"id": 1, "method": "library.list", "params": {}}`
- Reply: `{"id": 1, "result": ...}` or `{"id": 1, "error": {"code": "not_found", "message": "..."}}`
- After `events.subscribe`, the same connection also receives `{"event": "...", "data": ...}`.

Error codes: `bad_request`, `not_found`, `not_logged_in`, `auth_failed`, `network`, `io`, `unsupported`, `no_web_key`.

## Types

```ts
type Account = { username: string; display_name: string; avatar_url: string | null; points: number; softcore_points: number;
  web_api: boolean };                                // a web API key is stored. The key itself never leaves the daemon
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
  badge_locked_url: string; unlocked: boolean; unlocked_at: number | null; rarity: number | null /* % of players, any mode */;
  unlocks: number | null /* players who have it, any mode */; type: "progression" | "win" | "missable" | null };
type AchievementSet = { ra: RaGame; boxart_url: string | null; title_url: string | null; screenshot_url: string | null;   // need a web API key
  achievements: Achievement[]; total_points: number; earned_points: number; unlocked: number;
  players: number | null; median_beat: number | null; median_complete: number | null };   // seconds, casual
type Session = { id: string; game: Game | null; port_name: string; port_version: string;
  state: "identifying" | "loading" | "active" | "no_set" | "not_logged_in" | "error"; message: string | null;
  ra: RaGame | null; frames: number; dropped_frames: number; unlocked: number; total: number; started_at: number;
  challenges: Challenge[] };                         // in progress now, the oldest first
type Challenge = { id: number; title: string; description: string; badge_url: string };   // what to show, never its logic
type Corner = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
type ToastTheme = "unlockd" | "trophy" | "super16" | "dmg" | "cart64" | "arcade";
type Settings = { language: "system" | "en" | "es"; appearance: "system" | "graphite" | "bone";
  overlay: { enabled: boolean; position: Corner; theme: ToastTheme; opacity: number /* 0.3..1 */; scale: number /* 0.75..1.5 */; duration_ms: number /* 2000..10000 */;
    sound: boolean; volume: number /* 0..1 */; duck: boolean /* turn the game down while it sounds */;
    challenges: { enabled: boolean; position: Corner; theme: ToastTheme | null /* null: the one above */; detail: "badge" | "title" | "full";
      opacity: number /* 0.3..1 */; scale: number /* 0.75..1.5 */ } };
  quiver: { path: string | null; auto_sync: boolean }; onboarded: boolean };
type Status = { version: string; account: Account | null; sessions: Session[]; server: "online" | "offline" | "unknown"; warnings: string[];
  community: boolean /* other people's activity may be shown */; can_duck: boolean /* `overlay.duck` works on this computer */ };
type QuiverGame = { id: string; name: string; project: string | null; kind: Game["kind"]; console: Game["console"]; installed: boolean; rom_path: string | null; art: Game["art"]; already_added: boolean };
type Toast = { kind: "achievement" | "mastery" | "connected"; title: string; description: string; points: number | null; badge_url: string | null; game: string | null };
```

Read through the web API, with the user's own key:

```ts
type Award = "beaten-softcore" | "beaten-hardcore" | "completed" | "mastered";
type Profile = { username: string; avatar_url: string | null; motto: string; member_since: number | null;
  softcore_points: number; points: number; true_points: number; rank: { position: number; of: number } | null /* hardcore; RetroAchievements publishes no casual rank */;
  last_game: RaGame | null; rich_presence: string | null };
type ProfileGame = { ra: RaGame; console: { id: number; name: string }; total: number; unlocked: number; unlocked_hardcore: number;
  last_unlock_at: number | null; award: Award | null; award_at: number | null };
type ProfileUnlock = { achievement: Achievement /* always unlocked */; ra: RaGame; console_name: string; at: number; hardcore: boolean };
type Unlocks = { unlocks: ProfileUnlock[] /* newest first */; next: number | null /* pass as `before` */ };
type AchievementDetail = { id: number; author: string | null /* null without `Status.community` */; created_at: number | null; modified_at: number | null;
  unlocks: number; unlocks_hardcore: number; players: number };
type RecentUnlock = { user: string; avatar_url: string; at: number; hardcore: boolean };
type Master = { user: string; avatar_url: string; at: number };
type Comment = { user: string; avatar_url: string; at: number; text: string };
type Comments = { comments: Comment[] /* newest first, 20 at most */; total: number; next: number | null /* pass as `offset` */ };
type Week = { achievement: Achievement; ra: RaGame; console_name: string; starts_at: number | null };
```

## Methods

| Method | Params | Result |
|---|---|---|
| `daemon.status` | | `Status` |
| `daemon.shutdown` | | `null` |
| `account.login` | `{username, password}` | `Account` |
| `account.logout` | | `null`. Also forgets the web API key |
| `account.set_web_key` | `{key: string \| null}` | `Account`. Checks the key first; `null` forgets it. Web API questions still waiting then fail with `network`, as after `account.logout` |
| `profile.get` | | `Profile` |
| `profile.games` | | `ProfileGame[]`, the latest unlock first |
| `profile.unlocks` | `{before?}` | `Unlocks` |
| `ra.set` | `{game_id}` | `AchievementSet` of any game, in the library or not |
| `achievement.detail` | `{id, game_id}` | `AchievementDetail` |
| `achievement.recent` | `{id}` | `RecentUnlock[]`, 12 at most, newest first. Community |
| `achievement.comments` | `{id, offset?}` | `Comments`. Community |
| `ra.comments` | `{game_id, offset?}` | `Comments` about the game. Community |
| `ra.masters` | `{game_id}` | `Master[]`, who mastered it last (hardcore), 10 at most, newest first. Empty for games mastered by fewer than 10 players. Community |
| `achievement.week` | | `Week` or `null` |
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
| `overlay.preview_challenge` | | `null`. A sample joins `overlay.challenges` for 8 seconds |
| `overlay.sounding` | `{ms}` | `null`. The overlay says that a sound starts and how long it lasts. With `overlay.duck`, the running games are turned down meanwhile |
| `autostart.get` / `autostart.set` | / `{enabled}` | `{enabled, supported}` |
| `events.subscribe` | | `null` |

`profile.*`, `ra.set`, `achievement.*` answer `no_web_key` without a key and `auth_failed` when
RetroAchievements rejects it.

The methods marked as community carry other people's names, avatars and words. One constant in
the engine decides on them, off until RetroAchievements agrees. While it is off they answer
`unsupported` without asking anybody, and `Status.community` is false. Against a server on this
machine, which is a simulated one, they always work.

`game.achievements` works without one; with one it also fills
`unlocked_at`, `unlocks`, `players` and the medians, and answers without them if that fails.

The daemon asks the web API one question at a time, keeps answers in memory only, for minutes,
and never writes the key to a message or a log. `fresh: true` in any of these skips what it keeps.

## Events

`session.started`, `session.updated` (at once for state and unlocks, at most 10/s for challenges and 1/s for frame counters), `session.ended` carry a `Session`.
`achievement.unlocked` carries `{session_id, achievement, game}`. The overlay renders two events:
`overlay.toast` carries a `Toast`, and `overlay.challenges` the whole `Challenge[]` that should be
on screen, empty when there is none. The second one is also sent on subscribing. `settings.changed`, `library.changed`,
`account.changed` and `server.changed` carry the new value.

Achievement logic (trigger definitions) never appears in any message.
