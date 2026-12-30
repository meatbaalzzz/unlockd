//! The web API. It answers in the mixed spellings of the real one: numbers as text here and
//! there, an empty list instead of an empty object, and achievement logic nobody should pass on.

use std::collections::HashMap;

use serde_json::{Value, json};

use super::{MEMBER_SINCE, MockAchievement, MockGame, State, USERNAME, WEB_KEY, WEEKLY, now};

/// What the real service answers at most, however much there is.
const MOST: usize = 500;

/// Players who unlock things, besides the one being tested.
const OTHERS: &[&str] = &[
    "Marisol",
    "quietfern",
    "Tobias88",
    "okapi",
    "NeonHeron",
    "bitbaker",
    "Ysolde",
    "PaperTiger",
    "lowtide",
    "Gustavo",
    "mothlight",
    "Rook",
];

/// Days since the epoch to a date, after Howard Hinnant's `civil_from_days`.
fn date(seconds: u64) -> (String, String) {
    let z = seconds / 86_400 + 719_468;
    let (era, day) = (z / 146_097, z % 146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let m = (5 * day + 2) / 153;
    let (day, month) = (
        day - (153 * m + 2) / 5 + 1,
        if m < 10 { m + 3 } else { m - 9 },
    );
    let year = era * 400 + year + u64::from(month <= 2);
    let s = seconds % 86_400;
    (
        format!("{year:04}-{month:02}-{day:02}"),
        format!("{:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60),
    )
}

fn plain(seconds: u64) -> String {
    let (day, time) = date(seconds);
    format!("{day} {time}")
}

fn offset(seconds: u64) -> String {
    let (day, time) = date(seconds);
    format!("{day}T{time}+00:00")
}

fn zulu(seconds: u64) -> String {
    let (day, time) = date(seconds);
    format!("{day}T{time}.000000Z")
}

fn holders(game: &MockGame, a: &MockAchievement) -> u32 {
    (f64::from(game.players) * f64::from(a.rarity) / 100.0).round() as u32
}

fn true_ratio(a: &MockAchievement) -> u32 {
    (a.points as f32 * (100.0 / a.rarity.max(0.1)).sqrt()) as u32
}

impl State {
    pub(super) fn web_answer(&self, call: &str, p: &HashMap<String, String>) -> (u16, Value) {
        let get = |key: &str| p.get(key).map_or("", String::as_str);
        let number = |key: &str, default: usize| get(key).parse().unwrap_or(default);
        if get("y") != WEB_KEY {
            return (401, json!({"message": "Unauthenticated."}));
        }
        if p.contains_key("u") && !get("u").eq_ignore_ascii_case(USERNAME) {
            return (404, json!([]));
        }
        let id = |key: &str| get(key).parse::<u32>().unwrap_or(0);
        let game = |id: u32| self.games.iter().find(|g| g.id == id);
        let (count, skip) = (number("c", 100).min(MOST), number("o", 0));

        let answer = match call {
            "GetUserProfile" => self.profile(),
            "GetUserSummary" => {
                let mut profile = self.profile();
                profile["Rank"] = json!(4821);
                profile["TotalRanked"] = json!("91377");
                if let Some(g) = self.last_game() {
                    profile["LastGame"] = json!({
                        "ID": g.id, "Title": g.title, "ConsoleID": g.console_id,
                        "ConsoleName": console(g), "ImageIcon": icon(g),
                    });
                }
                profile
            }
            "GetUserCompletionProgress" => {
                let mut rows: Vec<_> = self
                    .games
                    .iter()
                    .filter_map(|g| Some((self.unlocks_of(g.id).map(|(_, at)| at).max()?, g)))
                    .collect();
                rows.sort_by_key(|(at, g)| (std::cmp::Reverse(*at), g.id));
                let total = rows.len();
                let rows: Vec<_> = rows
                    .into_iter()
                    .skip(skip)
                    .take(count)
                    .map(|(at, g)| self.progress(g, at))
                    .collect();
                json!({"Count": rows.len(), "Total": total, "Results": rows})
            }
            "GetAchievementsEarnedBetween" => {
                let (from, to) = (number("f", 0) as u64, number("t", 0) as u64);
                let mut rows: Vec<_> = [&self.unlocks, &self.hardcore]
                    .into_iter()
                    .enumerate()
                    .flat_map(|(mode, unlocks)| unlocks.iter().map(move |(a, at)| (*at, mode, *a)))
                    .filter(|(at, ..)| (from..=to).contains(at))
                    .collect();
                rows.sort_unstable();
                // The oldest ones stay, so whoever ignores the limit misses the latest.
                rows.truncate(MOST);
                rows.into_iter()
                    .filter_map(|(at, mode, id)| {
                        let g = self.owner(id)?;
                        let a = g.achievements.iter().find(|a| a.id == id)?;
                        Some(json!({
                            "Date": plain(at), "HardcoreMode": mode, "AchievementID": a.id,
                            "Title": a.title, "Description": a.description,
                            "BadgeName": a.id.to_string(), "Points": a.points,
                            "TrueRatio": true_ratio(a), "Type": a.kind, "Author": "Mock",
                            "GameTitle": g.title, "GameIcon": icon(g), "GameID": g.id,
                            "ConsoleName": console(g),
                        }))
                    })
                    .collect()
            }
            "GetGameInfoAndUserProgress" => match game(id("g")) {
                Some(g) => self.info(g),
                None => json!([]),
            },
            "GetGameProgression" => match game(id("i")) {
                Some(g) => {
                    let size = g.achievements.len() as u32;
                    let rows: Vec<_> = g
                        .achievements
                        .iter()
                        .map(|a| {
                            json!({
                                "ID": a.id, "Title": a.title, "Description": a.description,
                                "Points": a.points, "TrueRatio": true_ratio(a), "Type": a.kind,
                                "BadgeName": a.id.to_string(), "NumAwarded": holders(g, a),
                                "NumAwardedHardcore": holders(g, a) / 2,
                            })
                        })
                        .collect();
                    json!({
                        "ID": g.id, "Title": g.title, "ConsoleID": g.console_id,
                        "ConsoleName": console(g), "ImageIcon": icon(g),
                        "NumDistinctPlayers": g.players, "MedianTimeToBeat": size * 1100,
                        "MedianTimeToComplete": (size * 2700).to_string(),
                        "NumAchievements": size, "Achievements": rows,
                    })
                }
                None => return (404, json!([])),
            },
            "GetAchievementUnlocks" => match self.found(id("a")) {
                Some((g, a)) => self.unlockers(g, a, count, skip),
                None => return (404, json!({"Achievement": {"ID": null}, "Unlocks": []})),
            },
            "GetComments" => {
                let all = self.comments.get(&(id("t"), id("i")));
                let all = all.map_or(&[][..], Vec::as_slice);
                let row = |c: &super::Comment| {
                    json!({
                        "User": c.user, "ULID": format!("01MOCK{}", c.user),
                        "Submitted": zulu(c.at), "CommentText": c.text,
                    })
                };
                let rows: Vec<_> = if get("sort") == "-submitted" {
                    all.iter().rev().skip(skip).take(count).map(row).collect()
                } else {
                    all.iter().skip(skip).take(count).map(row).collect()
                };
                json!({"Count": rows.len(), "Total": all.len(), "Results": rows})
            }
            "GetGameRankAndScore" => match game(id("g")) {
                Some(g) => masters(g),
                None => json!({"success": false}),
            },
            "GetAchievementOfTheWeek" => match self.found(WEEKLY) {
                Some((g, a)) => {
                    let mut answer = self.unlockers(g, a, 50, 0);
                    answer["StartAt"] = json!(offset(now() / 604_800 * 604_800));
                    for key in ["TotalPlayers", "UnlocksCount", "UnlocksHardcoreCount"] {
                        answer[key] = json!(answer[key].to_string());
                    }
                    answer
                }
                None => json!({"Achievement": {"ID": null}, "StartAt": null, "Unlocks": []}),
            },
            _ => {
                return (
                    404,
                    json!({"message": "Not implemented by the mock server."}),
                );
            }
        };
        (200, answer)
    }

    fn found(&self, achievement_id: u32) -> Option<(&MockGame, &MockAchievement)> {
        let game = self.owner(achievement_id)?;
        let a = game.achievements.iter().find(|a| a.id == achievement_id)?;
        Some((game, a))
    }

    fn last_game(&self) -> Option<&MockGame> {
        let (id, _) = self.unlocks.iter().max_by_key(|(_, at)| **at)?;
        self.owner(*id)
    }

    fn profile(&self) -> Value {
        let sum = |hardcore: bool, value: fn(&MockAchievement) -> u32| -> u32 {
            self.unlocks
                .keys()
                .filter(|id| self.hardcore.contains_key(id) == hardcore)
                .filter_map(|id| self.found(*id))
                .map(|(_, a)| value(a))
                .sum()
        };
        json!({
            "User": USERNAME, "ULID": "01MOCKDEMO", "ID": 7, "UserPic": format!("/UserPic/{USERNAME}.png"),
            "MemberSince": plain(MEMBER_SINCE), "Motto": "One more try",
            "RichPresenceMsg": "Looking for the third lantern",
            "LastGameID": self.last_game().map_or(0, |g| g.id),
            "TotalPoints": sum(true, |a| a.points).to_string(),
            "TotalSoftcorePoints": sum(false, |a| a.points),
            "TotalTruePoints": sum(true, true_ratio),
        })
    }

    fn progress(&self, g: &MockGame, last: u64) -> Value {
        let size = g.achievements.len();
        let hardcore = |a: &&MockAchievement| self.hardcore.contains_key(&a.id);
        let casual = self.unlocks_of(g.id).count();
        let beaten = g.achievements.iter().any(|a| {
            a.kind.as_deref() == Some("win_condition") && self.unlocks.contains_key(&a.id)
        });
        let award = match () {
            () if g.achievements.iter().all(|a| hardcore(&a)) => Some("mastered"),
            () if casual == size => Some("completed"),
            () if beaten => Some("beaten-softcore"),
            () => None,
        };
        json!({
            "GameID": g.id, "Title": g.title, "ImageIcon": icon(g), "ConsoleID": g.console_id,
            "ConsoleName": console(g), "MaxPossible": size, "NumAwarded": casual.to_string(),
            "NumAwardedHardcore": g.achievements.iter().filter(hardcore).count(),
            "MostRecentAwardedDate": offset(last), "HighestAwardKind": award,
            "HighestAwardDate": award.map(|_| offset(last)),
        })
    }

    fn info(&self, g: &MockGame) -> Value {
        let mut rows = serde_json::Map::new();
        for (order, a) in g.achievements.iter().enumerate() {
            let mut row = json!({
                "ID": a.id, "NumAwarded": holders(g, a), "NumAwardedHardcore": holders(g, a) / 2,
                "Title": a.title, "Description": a.description, "Points": a.points.to_string(),
                "TrueRatio": true_ratio(a), "Author": "Mock", "DateModified": plain(MEMBER_SINCE),
                "DateCreated": plain(MEMBER_SINCE), "BadgeName": a.id.to_string(),
                "DisplayOrder": order, "MemAddr": a.trigger, "type": a.kind,
            });
            if let Some(at) = self.unlocks.get(&a.id) {
                row["DateEarned"] = json!(plain(*at));
            }
            if let Some(at) = self.hardcore.get(&a.id) {
                row["DateEarnedHardcore"] = json!(plain(*at));
            }
            rows.insert(a.id.to_string(), row);
        }
        json!({
            "ID": g.id, "Title": g.title, "ConsoleID": g.console_id, "ConsoleName": console(g),
            "ImageIcon": icon(g), "ImageBoxArt": format!("/Images/box{}.png", g.id),
            "ImageTitle": format!("/Images/title{}.png", g.id),
            // The one for games without any.
            "ImageIngame": if g.achievements.is_empty() { "/Images/000002.png".into() } else { format!("/Images/play{}.png", g.id) },
            "NumDistinctPlayers": g.players, "NumAchievements": rows.len(),
            "NumAwardedToUser": self.unlocks_of(g.id).count(),
            "RichPresencePatch": "Display:\nScore @Number(0xH0012)",
            // PHP's empty array.
            "Achievements": if rows.is_empty() { json!([]) } else { Value::Object(rows) },
        })
    }

    fn unlockers(&self, g: &MockGame, a: &MockAchievement, count: usize, skip: usize) -> Value {
        let holders = holders(g, a);
        let mut unlocks: Vec<_> = OTHERS
            .iter()
            .cycle()
            .skip(a.id as usize % OTHERS.len())
            .take(OTHERS.len().min(holders as usize))
            .enumerate()
            .map(|(i, user)| {
                let ago = (i as u64 + 1) * (3 + u64::from(a.id % 7)) * 7300;
                (now() - ago, *user, i % 3 == 0)
            })
            .collect();
        let own = [(&self.unlocks, false), (&self.hardcore, true)];
        unlocks.extend(
            own.iter()
                .filter_map(|(list, hardcore)| Some((*list.get(&a.id)?, USERNAME, *hardcore))),
        );
        unlocks.sort_by_key(|(at, ..)| std::cmp::Reverse(*at));
        let rows: Vec<_> = unlocks
            .into_iter()
            .skip(skip)
            .take(count)
            .map(|(at, user, hardcore)| {
                json!({
                    "User": user, "ULID": format!("01MOCK{user}"), "RAPoints": 1000,
                    "DateAwarded": zulu(at), "HardcoreMode": u32::from(hardcore),
                })
            })
            .collect();
        json!({
            "Achievement": {
                "ID": a.id, "Title": a.title, "Description": a.description, "Points": a.points,
                "TrueRatio": true_ratio(a), "Author": "Mock", "Type": a.kind,
                "DateCreated": plain(MEMBER_SINCE), "DateModified": plain(MEMBER_SINCE + 86_400),
            },
            "Console": {"ID": g.console_id, "Title": console(g)},
            "Game": {"ID": g.id, "Title": g.title},
            "UnlocksCount": holders, "UnlocksHardcoreCount": holders / 2,
            "TotalPlayers": g.players, "Unlocks": rows,
        })
    }
}

/// The latest ones. The real service sends nothing until ten players have mastered a game.
fn masters(g: &MockGame) -> Value {
    let hardest = g.achievements.iter().map(|a| holders(g, a) / 2).min();
    if hardest.unwrap_or(0) < 10 {
        return json!([]);
    }
    let row = |(i, user): (usize, &&str)| {
        let ago = (i as u64 + 1) * (40 + u64::from(g.id % 9)) * 7300;
        json!({
            "User": user, "ULID": format!("01MOCK{user}"), "NumAchievements": g.achievements.len(),
            "TotalScore": g.achievements.iter().map(|a| a.points).sum::<u32>(),
            "LastAward": plain(now() - ago),
        })
    };
    let from = g.id as usize % OTHERS.len();
    let players = OTHERS.iter().cycle().skip(from).take(10);
    players.enumerate().map(row).collect()
}

fn icon(g: &MockGame) -> String {
    format!("/Images/{}.png", g.id)
}

fn console(g: &MockGame) -> &'static str {
    match g.console_id {
        1 => "Genesis/Mega Drive",
        2 => "Nintendo 64",
        3 => "SNES/Super Famicom",
        5 => "Game Boy Advance",
        12 => "PlayStation",
        16 => "GameCube",
        _ => "Another console",
    }
}
