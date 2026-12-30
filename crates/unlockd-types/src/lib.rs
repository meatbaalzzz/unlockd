//! Wire types of the daemon protocol. `docs/IPC.md` is the source of truth.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Account {
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub points: u32,
    pub softcore_points: u32,
    /// A web API key is stored. The key itself never leaves the daemon.
    #[serde(default)]
    pub web_api: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Support {
    Live,
    Ready,
    Waiting,
    Unsupported,
    /// The console is not known, so nothing can be promised.
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RomStatus {
    Matched,
    Unmatched,
    Missing,
    Unverified,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rom {
    pub path: String,
    pub hash: Option<String>,
    pub status: RomStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RaGame {
    pub game_id: u32,
    pub title: String,
    pub icon_url: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Recomp,
    Decomp,
    Port,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Console {
    pub id: u32,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Quiver,
    Manual,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Runner {
    #[default]
    Native,
    Proton,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Art {
    pub capsule: Option<String>,
    pub hero: Option<String>,
    pub logo: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Game {
    pub id: String,
    pub name: String,
    pub project: Option<String>,
    pub kind: Kind,
    pub console: Option<Console>,
    pub source: Source,
    pub port_id: Option<String>,
    pub executable: Option<String>,
    pub runner: Runner,
    pub rom: Option<Rom>,
    pub ra: Option<RaGame>,
    pub support: Support,
    pub art: Art,
    /// Milliseconds since the Unix epoch.
    pub last_played: Option<i64>,
    /// Seconds.
    pub play_time: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AchievementType {
    Progression,
    Win,
    Missable,
}

/// Display data only. Trigger logic must never be added here.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Achievement {
    pub id: u32,
    pub title: String,
    pub description: String,
    pub points: u32,
    pub badge_url: String,
    pub badge_locked_url: String,
    pub unlocked: bool,
    pub unlocked_at: Option<i64>,
    /// Percentage of players who have it, in any mode.
    pub rarity: Option<f32>,
    /// Players who have it, in any mode.
    pub unlocks: Option<u32>,
    #[serde(rename = "type")]
    pub kind: Option<AchievementType>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AchievementSet {
    pub ra: RaGame,
    /// The front of its box, in whatever shape it was sold.
    pub boxart_url: Option<String>,
    /// Its title screen, and a moment of the game.
    pub title_url: Option<String>,
    pub screenshot_url: Option<String>,
    pub achievements: Vec<Achievement>,
    pub total_points: u32,
    pub earned_points: u32,
    pub unlocked: u32,
    pub players: Option<u32>,
    /// Seconds, in casual mode.
    pub median_beat: Option<u32>,
    pub median_complete: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Award {
    BeatenSoftcore,
    BeatenHardcore,
    Completed,
    Mastered,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rank {
    pub position: u32,
    pub of: u32,
}

/// Times here and below are milliseconds since the Unix epoch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub username: String,
    pub avatar_url: Option<String>,
    pub motto: String,
    pub member_since: Option<i64>,
    pub softcore_points: u32,
    pub points: u32,
    pub true_points: u32,
    /// Hardcore. RetroAchievements publishes no casual rank.
    pub rank: Option<Rank>,
    pub last_game: Option<RaGame>,
    pub rich_presence: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProfileGame {
    pub ra: RaGame,
    pub console: Console,
    pub total: u32,
    pub unlocked: u32,
    pub unlocked_hardcore: u32,
    pub last_unlock_at: Option<i64>,
    pub award: Option<Award>,
    pub award_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProfileUnlock {
    pub achievement: Achievement,
    pub ra: RaGame,
    pub console_name: String,
    pub at: i64,
    pub hardcore: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Unlocks {
    /// Newest first.
    pub unlocks: Vec<ProfileUnlock>,
    /// Where older ones start, or `None` when there cannot be any.
    pub next: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecentUnlock {
    pub user: String,
    pub avatar_url: String,
    pub at: i64,
    pub hardcore: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AchievementDetail {
    pub id: u32,
    pub author: Option<String>,
    pub created_at: Option<i64>,
    pub modified_at: Option<i64>,
    pub unlocks: u32,
    pub unlocks_hardcore: u32,
    pub players: u32,
}

/// Somebody who has every achievement of a game in hardcore mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Master {
    pub user: String,
    pub avatar_url: String,
    pub at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Comment {
    pub user: String,
    pub avatar_url: String,
    pub at: i64,
    /// Written by anybody: plain text, never markup.
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Comments {
    /// Newest first.
    pub comments: Vec<Comment>,
    pub total: u32,
    /// The offset of older ones.
    pub next: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Week {
    pub achievement: Achievement,
    pub ra: RaGame,
    pub console_name: String,
    pub starts_at: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionState {
    Identifying,
    Loading,
    Active,
    NoSet,
    NotLoggedIn,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    pub game: Option<Game>,
    pub port_name: String,
    pub port_version: String,
    pub state: SessionState,
    pub message: Option<String>,
    pub ra: Option<RaGame>,
    pub frames: u64,
    pub dropped_frames: u64,
    pub unlocked: u32,
    pub total: u32,
    /// Challenges the player is in the middle of, oldest first.
    #[serde(default)]
    pub challenges: Vec<Challenge>,
    pub started_at: i64,
}

/// An achievement that can be earned right now: everything its author asks for is met except
/// the last step. It ends when it is earned or when the player fails it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Challenge {
    pub id: u32,
    pub title: String,
    pub description: String,
    pub badge_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Corner {
    TopLeft,
    TopCenter,
    TopRight,
    BottomLeft,
    BottomCenter,
    BottomRight,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastTheme {
    Unlockd,
    Trophy,
    Super16,
    Dmg,
    Cart64,
    Arcade,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    System,
    En,
    Es,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    System,
    Graphite,
    Bone,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct OverlaySettings {
    pub enabled: bool,
    pub position: Corner,
    pub theme: ToastTheme,
    pub opacity: f32,
    pub scale: f32,
    pub duration_ms: u32,
    pub sound: bool,
    /// Loudness of the sound, from 0 to 1.
    pub volume: f32,
    /// Turns the game down while the sound plays.
    pub duck: bool,
    pub challenges: ChallengeSettings,
}

/// How much of a challenge is on screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChallengeDetail {
    Badge,
    Title,
    Full,
}

/// How the challenges in progress look over the game.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ChallengeSettings {
    pub enabled: bool,
    pub position: Corner,
    /// `None` follows the notification.
    pub theme: Option<ToastTheme>,
    pub detail: ChallengeDetail,
    pub opacity: f32,
    pub scale: f32,
}

impl Default for ChallengeSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            position: Corner::BottomRight,
            theme: None,
            detail: ChallengeDetail::Title,
            opacity: 0.85,
            scale: 1.0,
        }
    }
}

impl Default for OverlaySettings {
    fn default() -> Self {
        Self {
            enabled: true,
            position: Corner::TopRight,
            theme: ToastTheme::Unlockd,
            opacity: 0.95,
            scale: 1.0,
            duration_ms: 5000,
            sound: true,
            volume: 0.85,
            duck: false,
            challenges: ChallengeSettings::default(),
        }
    }
}

impl OverlaySettings {
    /// Forces every number into its documented range.
    pub fn clamp(&mut self) {
        let fix =
            |v: f32, lo: f32, hi: f32, d: f32| if v.is_finite() { v.clamp(lo, hi) } else { d };
        self.opacity = fix(self.opacity, 0.3, 1.0, 0.95);
        self.scale = fix(self.scale, 0.75, 1.5, 1.0);
        self.duration_ms = self.duration_ms.clamp(2000, 10_000);
        self.volume = fix(self.volume, 0.0, 1.0, 0.85);
        let c = &mut self.challenges;
        c.opacity = fix(c.opacity, 0.3, 1.0, 0.85);
        c.scale = fix(c.scale, 0.75, 1.5, 1.0);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct QuiverSettings {
    pub path: Option<String>,
    pub auto_sync: bool,
}

impl Default for QuiverSettings {
    fn default() -> Self {
        Self {
            path: None,
            auto_sync: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub language: Language,
    pub appearance: Appearance,
    pub overlay: OverlaySettings,
    pub quiver: QuiverSettings,
    pub onboarded: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: Language::System,
            appearance: Appearance::Graphite,
            overlay: OverlaySettings::default(),
            quiver: QuiverSettings::default(),
            onboarded: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerState {
    Online,
    Offline,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Status {
    pub version: String,
    pub account: Option<Account>,
    pub sessions: Vec<Session>,
    pub server: ServerState,
    /// Problems the user should know about, such as a damaged file that was set aside.
    #[serde(default)]
    pub warnings: Vec<String>,
    /// Other people's activity may be shown.
    #[serde(default)]
    pub community: bool,
    /// This system can turn a game down while a sound plays.
    #[serde(default)]
    pub can_duck: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuiverGame {
    pub id: String,
    pub name: String,
    pub project: Option<String>,
    pub kind: Kind,
    pub console: Option<Console>,
    pub installed: bool,
    pub rom_path: Option<String>,
    pub art: Art,
    pub already_added: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastKind {
    Achievement,
    Mastery,
    Connected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Toast {
    pub kind: ToastKind,
    pub title: String,
    pub description: String,
    pub points: Option<u32>,
    pub badge_url: Option<String>,
    pub game: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enums_use_the_documented_spelling() {
        assert_eq!(
            serde_json::to_string(&Corner::TopRight).unwrap(),
            "\"top-right\""
        );
        assert_eq!(
            serde_json::to_string(&ToastTheme::Cart64).unwrap(),
            "\"cart64\""
        );
        assert_eq!(
            serde_json::to_string(&SessionState::NotLoggedIn).unwrap(),
            "\"not_logged_in\""
        );
    }

    #[test]
    fn partial_settings_fall_back_to_defaults() {
        let s: Settings = serde_json::from_str(r#"{"overlay":{"theme":"dmg"}}"#).unwrap();
        assert_eq!(s.overlay.theme, ToastTheme::Dmg);
        assert_eq!(s.overlay.position, Corner::TopRight);
        assert_eq!(s.overlay.challenges, ChallengeSettings::default());
    }

    #[test]
    fn overlay_numbers_are_clamped() {
        let mut o = OverlaySettings {
            opacity: f32::NAN,
            scale: 9.0,
            duration_ms: 1,
            volume: -1.0,
            challenges: ChallengeSettings {
                scale: 0.0,
                ..Default::default()
            },
            ..Default::default()
        };
        o.clamp();
        assert_eq!((o.volume, o.challenges.scale), (0.0, 0.75));
        assert_eq!((o.opacity, o.scale, o.duration_ms), (0.95, 1.5, 2000));
    }
}
