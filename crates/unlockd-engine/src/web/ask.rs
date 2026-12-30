//! The questions Unlockd asks, answered in its own terms.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use unlockd_types::{
    Achievement, AchievementDetail, AchievementSet, AchievementType, Award, Comment, Comments,
    Console, Master, Profile, ProfileGame, ProfileUnlock, RaGame, Rank, RecentUnlock, Unlocks,
    Week,
};

use super::wire::{Earned, GameInfo, MasterRow, Named, Progress, Talk, Unlockers, User, Weekly};
use super::{Ask, BUSY, Web};
use crate::EngineError;

/// How long answers about a player are kept.
const PLAYER: Duration = Duration::from_secs(5 * 60);
/// How many players have what changes slowly.
const GAME: Duration = Duration::from_secs(30 * 60);

/// The most the web API returns, or accepts as a count.
const MOST: usize = 500;

const DAY: i64 = 86_400;
/// The first look back in time for unlocks.
const WINDOW: i64 = 30 * DAY;
/// A page of unlocks stops growing at any of these, and is cut at the last two. Every game in
/// it may cost a request.
const PAGE_GOAL: usize = 20;
const PAGE_UNLOCKS: usize = 60;
const PAGE_GAMES: usize = 8;
const PAGE_REQUESTS: usize = 8;

const NO_PICTURE: &str = "/000002.png";

const COMMENTS: u32 = 20;
const COMMENT_LENGTH: usize = 2000;
const RECENT: usize = 12;
const MASTERS: usize = 10;

/// What a comment is about, as the web API numbers it.
const ABOUT_GAME: &str = "1";
const ABOUT_ACHIEVEMENT: &str = "2";

fn kind(name: &str) -> Option<AchievementType> {
    match name {
        "progression" => Some(AchievementType::Progression),
        "win_condition" => Some(AchievementType::Win),
        "missable" => Some(AchievementType::Missable),
        _ => None,
    }
}

fn award(name: &str) -> Option<Award> {
    match name {
        "beaten-softcore" => Some(Award::BeatenSoftcore),
        "beaten-hardcore" => Some(Award::BeatenHardcore),
        "completed" => Some(Award::Completed),
        "mastered" => Some(Award::Mastered),
        _ => None,
    }
}

fn share(holders: u32, players: u32) -> Option<f32> {
    (players > 0).then(|| (holders as f32 * 100.0 / players as f32).min(100.0))
}

fn some(s: &str) -> Option<String> {
    Some(s.trim()).filter(|s| !s.is_empty()).map(str::to_owned)
}

/// Text by other people, without control characters and not longer than anybody would read.
fn clean(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let mut chars = text
        .trim()
        .chars()
        .filter(|c| *c == '\n' || !c.is_control());
    let mut out: String = chars.by_ref().take(COMMENT_LENGTH).collect();
    if chars.next().is_some() {
        out.push('…');
    }
    out
}

fn not_found() -> EngineError {
    EngineError::NotFound("RetroAchievements does not know this".into())
}

impl Web {
    fn game(&self, id: u32, title: &str, icon: &str) -> RaGame {
        RaGame {
            game_id: id,
            title: title.to_owned(),
            icon_url: some(icon).map(|path| self.picture(&path)),
        }
    }

    /// A picture of a game, or `None` for the one RetroAchievements shows when it has none.
    fn shot(&self, path: &str) -> Option<String> {
        some(path)
            .filter(|path| !path.ends_with(NO_PICTURE))
            .map(|path| self.picture(&path))
    }

    /// The first is for whoever has it.
    fn badges(&self, name: &str) -> (String, String) {
        // What RetroAchievements itself shows when there is none.
        let name = if name.is_empty() { "00000" } else { name };
        (
            self.picture(&format!("Badge/{name}.png")),
            self.picture(&format!("Badge/{name}_lock.png")),
        )
    }

    fn avatar(&self, user: &str) -> String {
        self.picture(&format!("UserPic/{user}.png"))
    }

    fn set(&self, info: &GameInfo) -> AchievementSet {
        let mut rows: Vec<_> = info.achievements.iter().filter(|a| a.id != 0).collect();
        rows.sort_by_key(|a| (a.order, a.id));
        let achievements: Vec<_> = rows
            .into_iter()
            .map(|a| {
                let (badge_url, badge_locked_url) = self.badges(&a.badge);
                let earned = [a.earned.0, a.earned_hardcore.0]
                    .into_iter()
                    .flatten()
                    .min();
                Achievement {
                    id: a.id,
                    title: a.title.clone(),
                    description: a.description.clone(),
                    points: a.points,
                    badge_url,
                    badge_locked_url,
                    unlocked: earned.is_some(),
                    unlocked_at: earned,
                    rarity: share(a.holders, info.players),
                    unlocks: Some(a.holders),
                    kind: kind(&a.kind),
                }
            })
            .collect();
        let earned = || achievements.iter().filter(|a| a.unlocked);
        AchievementSet {
            ra: self.game(info.id, &info.title, &info.icon),
            boxart_url: self.shot(&info.boxart),
            title_url: self.shot(&info.title_screen),
            screenshot_url: self.shot(&info.screenshot),
            total_points: achievements.iter().map(|a| a.points).sum(),
            earned_points: earned().map(|a| a.points).sum(),
            unlocked: earned().count() as u32,
            achievements,
            players: Some(info.players).filter(|n| *n > 0),
            median_beat: None,
            median_complete: None,
        }
    }
}

impl Ask<'_> {
    fn user(&self, call: &str, since: Option<Instant>) -> Result<Arc<User>, EngineError> {
        let mut query = vec![("u", self.access.username.as_str())];
        if call == "GetUserSummary" {
            query.extend([("g", "0"), ("a", "0")]);
        }
        let user: Arc<User> = self.get(call, &query, PLAYER, since)?;
        if user.name.is_empty() {
            return Err(not_found());
        }
        Ok(user)
    }

    /// The player's progress is in this one, unlike in [`Ask::progression`].
    fn info(&self, game: u32) -> Result<Arc<GameInfo>, EngineError> {
        let id = game.to_string();
        let query = [("u", self.access.username.as_str()), ("g", id.as_str())];
        let info: Arc<GameInfo> =
            self.get("GetGameInfoAndUserProgress", &query, PLAYER, self.since)?;
        if info.id == 0 {
            return Err(not_found());
        }
        Ok(info)
    }

    /// Only ever adds to an answer, so an older one will do.
    fn progression(&self, game: u32) -> Result<Arc<GameInfo>, EngineError> {
        self.get(
            "GetGameProgression",
            &[("i", &game.to_string())],
            GAME,
            None,
        )
    }

    /// Checks the key.
    pub fn check(&self) -> Result<(), EngineError> {
        self.user("GetUserProfile", self.since).map(drop)
    }

    pub fn profile(&self) -> Result<Profile, EngineError> {
        // The summary has everything, but it is slow and may not arrive.
        let user = match self.user("GetUserSummary", self.since) {
            Err(EngineError::Network(m)) if m != BUSY => self.user("GetUserProfile", self.since)?,
            user => user?,
        };
        let last_game = match &user.last_game {
            Named { id: 0, .. } if user.last_game_id == 0 => None,
            Named { id: 0, .. } => self
                .progression(user.last_game_id)
                .ok()
                .filter(|g| g.id != 0)
                .map(|g| self.web.game(g.id, &g.title, &g.icon)),
            g => Some(self.web.game(g.id, &g.title, &g.icon)),
        };
        Ok(Profile {
            username: user.name.clone(),
            avatar_url: some(&user.picture).map(|path| self.web.picture(&path)),
            motto: clean(&user.motto),
            member_since: user.member_since.0,
            softcore_points: user.softcore_points,
            points: user.points,
            true_points: user.true_points,
            rank: (user.rank > 0).then_some(Rank {
                position: user.rank,
                of: user.ranked.max(user.rank),
            }),
            last_game,
            rich_presence: Some(clean(&user.presence)).filter(|s| !s.is_empty() && s != "Unknown"),
        })
    }

    pub fn games(&self) -> Result<Vec<ProfileGame>, EngineError> {
        let count = MOST.to_string();
        let (mut games, mut seen, mut offset) = (Vec::new(), HashSet::new(), 0);
        loop {
            let from = offset.to_string();
            let query = [
                ("u", self.access.username.as_str()),
                ("c", &count),
                ("o", &from),
            ];
            let page: Arc<Progress> =
                self.get("GetUserCompletionProgress", &query, PLAYER, self.since)?;
            let Some(rows) = &page.rows else {
                return Err(self.refuse("GetUserCompletionProgress"));
            };
            for g in rows {
                // A game that moved up between two pages comes twice.
                if g.game_id == 0 || !seen.insert(g.game_id) {
                    continue;
                }
                games.push(ProfileGame {
                    ra: self.web.game(g.game_id, &g.title, &g.icon),
                    console: Console {
                        id: g.console_id,
                        name: g.console_name.clone(),
                    },
                    total: g.total,
                    unlocked: g.unlocked,
                    unlocked_hardcore: g.unlocked_hardcore,
                    last_unlock_at: g.last_unlock.0,
                    award: award(&g.award),
                    award_at: g.award_at.0,
                });
            }
            offset += rows.len();
            if rows.is_empty() || offset >= page.total as usize {
                break;
            }
        }
        games.sort_by_key(|g| std::cmp::Reverse(g.last_unlock_at));
        Ok(games)
    }

    fn earned(&self, from: i64, to: i64) -> Result<Arc<Vec<Earned>>, EngineError> {
        let (from, to) = (from.to_string(), to.to_string());
        let query = [
            ("u", self.access.username.as_str()),
            ("f", from.as_str()),
            ("t", to.as_str()),
        ];
        let call = "GetAchievementsEarnedBetween";
        let rows: Arc<Vec<Earned>> = self.get(call, &query, PLAYER, self.since)?;
        // An object with a message reads as one row about nothing.
        if !rows.is_empty() && rows.iter().all(|r| r.id == 0) {
            return Err(self.refuse(call));
        }
        Ok(rows)
    }

    /// Unlocks from before `before`, or the latest. The API only looks at a span of time and
    /// silently drops what does not fit into an answer, so this looks for a span that does.
    pub fn unlocks(&self, before: Option<i64>) -> Result<Unlocks, EngineError> {
        // Both ends of a span count, in seconds.
        let mut to = match before {
            Some(ms) => ms.saturating_add(999).div_euclid(1000).saturating_sub(1),
            // Rounded up, so that asking again soon is the same question.
            None => {
                let now = SystemTime::now().duration_since(UNIX_EPOCH);
                (now.map_or(0, |d| d.as_secs() as i64) / 300 + 1) * 300
            }
        };
        let joined = self.user("GetUserProfile", None)?.member_since.0;
        // The time zone of these dates is not documented. RetroAchievements opened in 2012.
        let first = joined.map_or(1_325_376_000, |ms| ms.div_euclid(1000) - DAY);

        let mut span = WINDOW;
        let mut found: Vec<ProfileUnlock> = Vec::new();
        for asked in 1..=PAGE_REQUESTS {
            if to < first || found.len() >= PAGE_GOAL {
                break;
            }
            let from = to.saturating_sub(span).max(first);
            let rows = self.earned(from, to)?;
            // Never without an end, or the next page would be this one again.
            if rows.len() >= MOST && from < to && asked < PAGE_REQUESTS {
                if !found.is_empty() {
                    break;
                }
                span = (to - from) / 6;
                continue;
            }
            self.collect(&rows, &mut found);
            to = from - 1;
            span = span.saturating_mul(4);
        }

        found.sort_by_key(|u| (std::cmp::Reverse(u.at), u.achievement.id));
        let mut next = (to >= first).then_some((to + 1) * 1000);
        let mut games = HashSet::new();
        let full = found.iter().enumerate().position(|(i, u)| {
            games.insert(u.ra.game_id);
            i >= PAGE_UNLOCKS || games.len() > PAGE_GAMES
        });
        // Between two different times, because the next page starts from one.
        let cut = full.and_then(|full| (1..=full).rev().find(|i| found[i - 1].at != found[*i].at));
        if let Some(cut) = cut {
            next = Some(found[cut - 1].at);
            found.truncate(cut);
        }
        self.add_rarity(&mut found);
        Ok(Unlocks {
            unlocks: found,
            next,
        })
    }

    /// An achievement earned in both modes comes twice. It counts from the first time.
    fn collect(&self, rows: &[Earned], found: &mut Vec<ProfileUnlock>) {
        let mut places: HashMap<u32, usize> = HashMap::new();
        for (i, u) in found.iter().enumerate() {
            places.insert(u.achievement.id, i);
        }
        for row in rows {
            let (true, Some(at)) = (row.id != 0, row.at.0) else {
                continue;
            };
            if let Some(i) = places.get(&row.id) {
                let known = &mut found[*i];
                known.hardcore |= row.hardcore;
                known.at = known.at.min(at);
                known.achievement.unlocked_at = Some(known.at);
                continue;
            }
            places.insert(row.id, found.len());
            let (badge_url, badge_locked_url) = self.web.badges(&row.badge);
            found.push(ProfileUnlock {
                achievement: Achievement {
                    id: row.id,
                    title: row.title.clone(),
                    description: row.description.clone(),
                    points: row.points,
                    badge_url,
                    badge_locked_url,
                    unlocked: true,
                    unlocked_at: Some(at),
                    rarity: None,
                    unlocks: None,
                    kind: kind(&row.kind),
                },
                ra: self.web.game(row.game_id, &row.game_title, &row.game_icon),
                console_name: row.console_name.clone(),
                at,
                hardcore: row.hardcore,
            });
        }
    }

    fn add_rarity(&self, unlocks: &mut [ProfileUnlock]) {
        let mut games: HashMap<u32, Option<Arc<GameInfo>>> = HashMap::new();
        let mut reachable = true;
        for u in unlocks {
            let game = games.entry(u.ra.game_id).or_insert_with(|| {
                if !reachable {
                    return None;
                }
                let answer = self.progression(u.ra.game_id);
                // One game may be missing, but a server that is gone is gone for all of them.
                reachable = !matches!(answer, Err(EngineError::Network(_)));
                answer.ok()
            });
            let Some(game) = game else { continue };
            if let Some(a) = game.achievements.iter().find(|a| a.id == u.achievement.id) {
                u.achievement.rarity = share(a.holders, game.players);
                u.achievement.unlocks = Some(a.holders);
            }
        }
    }

    pub fn set(&self, game: u32) -> Result<AchievementSet, EngineError> {
        let mut set = self.web.set(&*self.info(game)?);
        if let Ok(g) = self.progression(game) {
            set.median_beat = Some(g.median_beat).filter(|n| *n > 0);
            set.median_complete = Some(g.median_complete).filter(|n| *n > 0);
        }
        Ok(set)
    }

    pub fn detail(&self, id: u32, game: u32) -> Result<AchievementDetail, EngineError> {
        let info = self.info(game)?;
        let a = info.achievements.iter().find(|a| a.id == id && id != 0);
        let a = a.ok_or_else(not_found)?;
        Ok(AchievementDetail {
            id,
            // Another player's name.
            author: some(&a.author).filter(|_| self.web.community().is_ok()),
            created_at: a.created.0,
            modified_at: a.modified.0,
            unlocks: a.holders,
            unlocks_hardcore: a.holders_hardcore,
            players: info.players,
        })
    }

    pub fn recent(&self, id: u32) -> Result<Vec<RecentUnlock>, EngineError> {
        self.web.community()?;
        // Some more than are shown, because a player may be in it once for each mode.
        let query = [("a", id.to_string()), ("c", "50".into()), ("o", "0".into())];
        let query = query.each_ref().map(|(k, v)| (*k, v.as_str()));
        let answer: Arc<Unlockers> =
            self.get("GetAchievementUnlocks", &query, PLAYER, self.since)?;
        if answer.achievement.id == 0 {
            return Err(not_found());
        }
        let mut recent: Vec<RecentUnlock> = Vec::new();
        for row in &answer.rows {
            let (false, Some(at)) = (row.user.is_empty(), row.at.0) else {
                continue;
            };
            match recent.iter_mut().find(|u| u.user == row.user) {
                Some(known) => {
                    known.hardcore |= row.hardcore;
                    known.at = known.at.max(at);
                }
                None => recent.push(RecentUnlock {
                    user: row.user.clone(),
                    avatar_url: self.web.avatar(&row.user),
                    at,
                    hardcore: row.hardcore,
                }),
            }
        }
        recent.sort_by_key(|u| std::cmp::Reverse(u.at));
        recent.truncate(RECENT);
        Ok(recent)
    }

    /// Who mastered a game last.
    pub fn masters(&self, game: u32) -> Result<Vec<Master>, EngineError> {
        self.web.community()?;
        let query = [("g", game.to_string()), ("t", "1".into())];
        let query = query.each_ref().map(|(k, v)| (*k, v.as_str()));
        let rows: Arc<Vec<MasterRow>> =
            self.get("GetGameRankAndScore", &query, PLAYER, self.since)?;
        // For a game that does not exist: `{"success": false}`, read as one row without a name.
        if !rows.is_empty() && rows.iter().all(|m| m.user.is_empty()) {
            return Err(not_found());
        }
        let mut masters: Vec<_> = rows
            .iter()
            .filter_map(|m| {
                Some(Master {
                    user: some(&m.user)?,
                    avatar_url: self.web.avatar(&m.user),
                    at: m.at.0?,
                })
            })
            .collect();
        masters.sort_by_key(|m| std::cmp::Reverse(m.at));
        masters.truncate(MASTERS);
        Ok(masters)
    }

    pub fn game_comments(&self, game: u32, offset: u32) -> Result<Comments, EngineError> {
        self.comments(ABOUT_GAME, game, offset)
    }

    pub fn achievement_comments(&self, id: u32, offset: u32) -> Result<Comments, EngineError> {
        self.comments(ABOUT_ACHIEVEMENT, id, offset)
    }

    fn comments(&self, about: &str, id: u32, offset: u32) -> Result<Comments, EngineError> {
        self.web.community()?;
        let (id, count, from) = (id.to_string(), COMMENTS.to_string(), offset.to_string());
        let query = [
            ("i", id.as_str()),
            ("t", about),
            ("sort", "-submitted"),
            ("c", &count),
            ("o", &from),
        ];
        let page: Arc<Talk> = self.get("GetComments", &query, PLAYER, self.since)?;
        // The site logs changes to a set as comments by this user.
        let people = page.rows.iter().filter(|c| c.user != "Server");
        let comments: Vec<_> = people
            .filter_map(|c| {
                Some(Comment {
                    user: some(&c.user)?,
                    avatar_url: self.web.avatar(&c.user),
                    at: c.at.0?,
                    text: some(&clean(&c.text))?,
                })
            })
            .collect();
        let read = page.rows.len() as u32;
        let end = offset.saturating_add(read);
        Ok(Comments {
            total: page.total.saturating_sub(read - comments.len() as u32),
            next: (read > 0 && end < page.total).then_some(end),
            comments,
        })
    }

    pub fn week(&self) -> Result<Option<Week>, EngineError> {
        let week: Arc<Weekly> = self.get("GetAchievementOfTheWeek", &[], PLAYER, self.since)?;
        let a = &week.achievement;
        if a.id == 0 {
            return Ok(None);
        }
        // Has the pictures, and whether the player has it.
        let set = self.web.set(&*self.info(week.game.id)?);
        let known = set.achievements.into_iter().find(|b| b.id == a.id);
        let achievement = known.unwrap_or_else(|| {
            let (badge_url, badge_locked_url) = self.web.badges("");
            Achievement {
                id: a.id,
                title: a.title.clone(),
                description: a.description.clone(),
                points: a.points,
                badge_url,
                badge_locked_url,
                unlocked: false,
                unlocked_at: None,
                rarity: share(week.unlocks, week.players),
                unlocks: Some(week.unlocks),
                kind: kind(&a.kind),
            }
        });
        Ok(Some(Week {
            achievement,
            ra: set.ra,
            console_name: week.console.title.clone(),
            starts_at: week.starts_at.0,
        }))
    }
}
