//! Reads what the web API answers. It is generous: names match in any capitalisation, numbers
//! may be text, and whatever is missing or of another kind counts as empty.
//!
//! `MemAddr` and `RichPresencePatch` hold achievement logic. They have no field here, so the
//! parser steps over them and nothing after it can hold them. Never add them.

use std::fmt;
use std::marker::PhantomData;

use serde::de::{Deserialize, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};

pub trait Wire: Default {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error>;
}

/// Makes a [`Wire`] usable where serde wants its own trait.
pub struct Read<T>(pub T);

impl<'de, T: Wire> Deserialize<'de> for Read<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        T::read(d).map(Read)
    }
}

/// The visitor methods for values that are neither a list nor an object.
macro_rules! scalars_are_empty {
    () => {
        fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
            f.write_str("anything")
        }
        fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
        fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
        fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
        fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
        fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
        fn visit_unit<E>(self) -> Result<Self::Value, E> {
            Ok(Default::default())
        }
    };
}

fn drain_list<'de, A: SeqAccess<'de>>(mut list: A) -> Result<(), A::Error> {
    while list.next_element::<IgnoredAny>()?.is_some() {}
    Ok(())
}

fn drain_object<'de, A: MapAccess<'de>>(mut object: A) -> Result<(), A::Error> {
    while object.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
    Ok(())
}

#[derive(Default)]
enum Scalar {
    #[default]
    Nothing,
    Number(f64),
    Text(String),
}

impl<'de> Deserialize<'de> for Scalar {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Any;
        impl<'de> Visitor<'de> for Any {
            type Value = Scalar;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("anything")
            }
            fn visit_bool<E>(self, v: bool) -> Result<Scalar, E> {
                Ok(Scalar::Number(f64::from(u8::from(v))))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Scalar, E> {
                Ok(Scalar::Number(v as f64))
            }
            fn visit_u64<E>(self, v: u64) -> Result<Scalar, E> {
                Ok(Scalar::Number(v as f64))
            }
            fn visit_f64<E>(self, v: f64) -> Result<Scalar, E> {
                Ok(Scalar::Number(v))
            }
            fn visit_str<E>(self, v: &str) -> Result<Scalar, E> {
                Ok(Scalar::Text(v.to_owned()))
            }
            fn visit_unit<E>(self) -> Result<Scalar, E> {
                Ok(Scalar::Nothing)
            }
            fn visit_seq<A: SeqAccess<'de>>(self, list: A) -> Result<Scalar, A::Error> {
                drain_list(list).map(|()| Scalar::Nothing)
            }
            fn visit_map<A: MapAccess<'de>>(self, object: A) -> Result<Scalar, A::Error> {
                drain_object(object).map(|()| Scalar::Nothing)
            }
        }
        d.deserialize_any(Any)
    }
}

impl Wire for String {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Scalar::deserialize(d)? {
            Scalar::Nothing => String::new(),
            Scalar::Number(n) => n.to_string(),
            Scalar::Text(s) => s,
        })
    }
}

impl Wire for u32 {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Scalar::deserialize(d)? {
            Scalar::Nothing => 0,
            Scalar::Number(n) => n as u32,
            Scalar::Text(s) => s.trim().parse::<f64>().unwrap_or(0.0) as u32,
        })
    }
}

impl Wire for bool {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Scalar::deserialize(d)? {
            Scalar::Nothing => false,
            Scalar::Number(n) => n != 0.0,
            Scalar::Text(s) => matches!(s.trim(), "1" | "true"),
        })
    }
}

/// A moment in milliseconds since the Unix epoch.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct When(pub Option<i64>);

impl Wire for When {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(When(match Scalar::deserialize(d)? {
            Scalar::Text(s) => moment(&s),
            _ => None,
        }))
    }
}

/// `2023-10-27 02:52:34` is UTC. `T`, fractions of a second and an offset are understood too.
fn moment(s: &str) -> Option<i64> {
    let number = |from: usize, to: usize| -> Option<i64> {
        let digits = s.get(from..to)?;
        let plain = digits.bytes().all(|b| b.is_ascii_digit());
        plain.then(|| digits.parse().ok()).flatten()
    };
    let (year, month, day) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    let (hour, minute, second) = (number(11, 13)?, number(14, 16)?, number(17, 19)?);
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let offset = match s.rfind(['+', '-']).filter(|at| *at >= 19) {
        Some(at) => {
            let away = number(at + 1, at + 3)? * 60 + number(at + 4, at + 6).unwrap_or(0);
            if s.as_bytes()[at] == b'-' {
                -away
            } else {
                away
            }
        }
        None => 0,
    };
    // Howard Hinnant's `days_from_civil`: years start in March, so a leap day comes last.
    let y = if month <= 2 { year - 1 } else { year };
    let (era, of_era) = (y / 400, y % 400);
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468;
    Some((((days * 24 + hour) * 60 + minute - offset) * 60 + second) * 1000)
}

/// A list, or an object used as one.
impl<T: Wire> Wire for Vec<T> {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Rows<T>(PhantomData<T>);
        impl<'de, T: Wire> Visitor<'de> for Rows<T> {
            type Value = Vec<T>;
            scalars_are_empty!();
            fn visit_seq<A: SeqAccess<'de>>(self, mut list: A) -> Result<Vec<T>, A::Error> {
                let mut rows = Vec::new();
                while let Some(Read(row)) = list.next_element()? {
                    rows.push(row);
                }
                Ok(rows)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut object: A) -> Result<Vec<T>, A::Error> {
                let mut rows = Vec::new();
                while let Some((_, Read(row))) = object.next_entry::<IgnoredAny, Read<T>>()? {
                    rows.push(row);
                }
                Ok(rows)
            }
        }
        d.deserialize_any(Rows(PhantomData))
    }
}

/// `None` when there is no such field at all.
impl<T: Wire> Wire for Option<Vec<T>> {
    fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Vec::read(d).map(Some)
    }
}

/// Objects, with the name of each field in lowercase.
macro_rules! wire {
    ($($(#[$doc:meta])* $name:ident { $($field:ident: $type:ty = $key:literal,)* })*) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, Default)]
        pub struct $name {
            $(pub $field: $type,)*
        }

        impl Wire for $name {
            fn read<'de, D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                struct Fields;
                impl<'de> Visitor<'de> for Fields {
                    type Value = $name;
                    scalars_are_empty!();
                    // PHP writes an empty object as an empty list.
                    fn visit_seq<A: SeqAccess<'de>>(self, list: A) -> Result<$name, A::Error> {
                        drain_list(list).map(|()| $name::default())
                    }
                    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<$name, A::Error> {
                        let mut out = $name::default();
                        while let Some(key) = m.next_key::<String>()? {
                            match key.to_ascii_lowercase().as_str() {
                                $($key => out.$field = m.next_value::<Read<$type>>()?.0,)*
                                _ => drop(m.next_value::<IgnoredAny>()?),
                            }
                        }
                        Ok(out)
                    }
                }
                d.deserialize_any(Fields)
            }
        }
    )*};
}

wire! {
    /// `GetUserProfile`, and `GetUserSummary`, which adds the rank and the last game.
    User {
        name: String = "user",
        picture: String = "userpic",
        member_since: When = "membersince",
        presence: String = "richpresencemsg",
        last_game_id: u32 = "lastgameid",
        points: u32 = "totalpoints",
        softcore_points: u32 = "totalsoftcorepoints",
        true_points: u32 = "totaltruepoints",
        motto: String = "motto",
        rank: u32 = "rank",
        ranked: u32 = "totalranked",
        last_game: Named = "lastgame",
    }
    /// A game or a console, which the API describes alike.
    Named {
        id: u32 = "id",
        title: String = "title",
        icon: String = "imageicon",
    }
    Progress {
        total: u32 = "total",
        rows: Option<Vec<ProgressRow>> = "results",
    }
    ProgressRow {
        game_id: u32 = "gameid",
        title: String = "title",
        icon: String = "imageicon",
        console_id: u32 = "consoleid",
        console_name: String = "consolename",
        total: u32 = "maxpossible",
        unlocked: u32 = "numawarded",
        unlocked_hardcore: u32 = "numawardedhardcore",
        last_unlock: When = "mostrecentawardeddate",
        award: String = "highestawardkind",
        award_at: When = "highestawarddate",
    }
    Earned {
        at: When = "date",
        hardcore: bool = "hardcoremode",
        id: u32 = "achievementid",
        title: String = "title",
        description: String = "description",
        badge: String = "badgename",
        points: u32 = "points",
        kind: String = "type",
        game_id: u32 = "gameid",
        game_title: String = "gametitle",
        game_icon: String = "gameicon",
        console_name: String = "consolename",
    }
    /// `GetGameInfoAndUserProgress` and `GetGameProgression`. Only the first knows the player.
    GameInfo {
        id: u32 = "id",
        title: String = "title",
        icon: String = "imageicon",
        boxart: String = "imageboxart",
        title_screen: String = "imagetitle",
        screenshot: String = "imageingame",
        players: u32 = "numdistinctplayers",
        median_beat: u32 = "mediantimetobeat",
        median_complete: u32 = "mediantimetocomplete",
        achievements: Vec<Row> = "achievements",
    }
    Row {
        id: u32 = "id",
        title: String = "title",
        description: String = "description",
        points: u32 = "points",
        badge: String = "badgename",
        kind: String = "type",
        order: u32 = "displayorder",
        author: String = "author",
        created: When = "datecreated",
        modified: When = "datemodified",
        holders: u32 = "numawarded",
        holders_hardcore: u32 = "numawardedhardcore",
        earned: When = "dateearned",
        earned_hardcore: When = "dateearnedhardcore",
    }
    /// `GetAchievementOfTheWeek`. It also lists who unlocked it: their names are left out here
    /// for the same reason as achievement logic.
    Weekly {
        achievement: Subject = "achievement",
        console: Named = "console",
        game: Named = "game",
        unlocks: u32 = "unlockscount",
        players: u32 = "totalplayers",
        starts_at: When = "startat",
    }
    Subject {
        id: u32 = "id",
        title: String = "title",
        description: String = "description",
        points: u32 = "points",
        kind: String = "type",
    }
    /// `GetAchievementUnlocks`. Community.
    Unlockers {
        achievement: Named = "achievement",
        rows: Vec<UnlockRow> = "unlocks",
    }
    UnlockRow {
        user: String = "user",
        at: When = "dateawarded",
        hardcore: bool = "hardcoremode",
    }
    /// `GetGameRankAndScore`. Community. Points and places are left out: Unlockd compares nobody.
    MasterRow {
        user: String = "user",
        at: When = "lastaward",
    }
    /// `GetComments`. Community.
    Talk {
        total: u32 = "total",
        rows: Vec<TalkRow> = "results",
    }
    TalkRow {
        user: String = "user",
        at: When = "submitted",
        text: String = "commenttext",
    }
}
