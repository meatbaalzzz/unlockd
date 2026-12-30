//! What the web API adds, with the player's own key. The key stays in the login's file and
//! in requests to RetroAchievements; no answer, event, error or log line holds it.

use std::collections::HashMap;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;
use unlockd_engine::EngineError;
use unlockd_engine::web::{Access, Ask, WebKey};
use unlockd_types::{
    Account, AchievementDetail, AchievementSet, Comments, Master, Profile, ProfileGame,
    RecentUnlock, Unlocks, Week,
};
use zeroize::Zeroizing;

use super::App;
use crate::error::{ApiError, ApiResult, Code};
use crate::process::lock;
use crate::{consoles, store};

/// Below what the app waits for an answer.
const LIMIT: Duration = Duration::from_secs(60);
/// For what a list of achievements can do without.
const EXTRA_LIMIT: Duration = Duration::from_secs(10);

impl App {
    /// `None` without a key.
    fn access(&self) -> Option<Access> {
        let st = lock(&self.state);
        let login = st.login.as_ref()?;
        Some(
            self.web
                .access(login.username.clone(), login.web_key.clone()?),
        )
    }

    fn ask(&self, access: Access, fresh: bool, limit: Duration) -> Ask<'_> {
        let mut unsettled = lock(&self.unsettled);
        // Counted after taking the list: whatever is in it was counted before it got there.
        let delivered = self.engine().is_ok_and(|e| e.pending_unlocks() == 0);
        for (game, achievement) in unsettled.iter() {
            self.web.forget_unlock(*game, *achievement);
        }
        if delivered {
            unsettled.clear();
        }
        self.web.ask(access, fresh, limit)
    }

    fn web<T>(
        &self,
        fresh: bool,
        question: impl FnOnce(&Ask) -> Result<T, EngineError>,
    ) -> ApiResult<T> {
        let access = self
            .access()
            .ok_or_else(|| ApiError::new(Code::NoWebKey, "add your web API key first"))?;
        Ok(question(&self.ask(access, fresh, LIMIT))?)
    }

    pub(super) fn set_web_key(&self, key: Option<WebKey>) -> ApiResult<Account> {
        let not_logged_in =
            || ApiError::new(Code::NotLoggedIn, "log in to RetroAchievements first");
        let mut checked = None;
        // Before anything is locked: logging out does not wait for a slow server.
        if let Some(key) = &key {
            let access = {
                let st = lock(&self.state);
                let login = st.login.as_ref().ok_or_else(not_logged_in)?;
                self.web.access(login.username.clone(), key.clone())
            };
            checked = Some(access.username().to_owned());
            self.ask(access, true, LIMIT).check()?;
        }
        let _one_at_a_time = lock(&self.account);
        let mut st = lock(&self.state);
        let mut login = st.login.clone().ok_or_else(not_logged_in)?;
        if checked.is_some_and(|username| username != login.username) {
            return Err(not_logged_in());
        }
        login.web_key = key;
        login.refresh_web_api();
        store::save(&self.paths.credentials(), &login, 0o600)?;
        let account = login.account.clone();
        st.login = Some(login);
        self.web.forget();
        self.hub.emit("account.changed", &account);
        Ok(account)
    }

    pub(super) fn profile(&self, p: Fresh) -> ApiResult<Profile> {
        self.web(p.fresh, |ask| ask.profile())
    }

    pub(super) fn profile_games(&self, p: Fresh) -> ApiResult<Vec<ProfileGame>> {
        let mut games = self.web(p.fresh, |ask| ask.games())?;
        for g in &mut games {
            // The same names as in the library.
            match consoles::by_id(g.console.id) {
                Some(console) => g.console = console,
                None => g.console.name = consoles::familiar(&g.console.name),
            }
        }
        Ok(games)
    }

    pub(super) fn unlocks(&self, p: UnlockParams) -> ApiResult<Unlocks> {
        let mut page = self.web(p.fresh, |ask| ask.unlocks(p.before))?;
        for u in &mut page.unlocks {
            u.console_name = consoles::familiar(&u.console_name);
        }
        Ok(page)
    }

    pub(super) fn ra_set(&self, p: SetParams) -> ApiResult<AchievementSet> {
        self.web(p.fresh, |ask| ask.set(p.game_id))
    }

    pub(super) fn detail(&self, p: DetailParams) -> ApiResult<AchievementDetail> {
        self.web(p.fresh, |ask| ask.detail(p.id, p.game_id))
    }

    pub(super) fn recent(&self, p: AchievementParams) -> ApiResult<Vec<RecentUnlock>> {
        // Before looking for a key, which would not help.
        self.web.community()?;
        self.web(p.fresh, |ask| ask.recent(p.id))
    }

    pub(super) fn comments(&self, p: CommentParams) -> ApiResult<Comments> {
        self.web.community()?;
        self.web(p.fresh, |ask| {
            ask.achievement_comments(p.id, p.offset.unwrap_or(0))
        })
    }

    pub(super) fn game_comments(&self, p: GameCommentParams) -> ApiResult<Comments> {
        self.web.community()?;
        self.web(p.fresh, |ask| {
            ask.game_comments(p.game_id, p.offset.unwrap_or(0))
        })
    }

    pub(super) fn masters(&self, p: SetParams) -> ApiResult<Vec<Master>> {
        self.web.community()?;
        self.web(p.fresh, |ask| ask.masters(p.game_id))
    }

    pub(super) fn week(&self, p: Fresh) -> ApiResult<Option<Week>> {
        let mut week = self.web(p.fresh, |ask| ask.week())?;
        if let Some(week) = &mut week {
            week.console_name = consoles::familiar(&week.console_name);
        }
        Ok(week)
    }

    /// Adds what the emulator API does not tell. Without a key or an answer, nothing changes.
    pub(super) fn add_web_data(&self, set: &mut AchievementSet, fresh: bool) {
        let Some(access) = self.access() else { return };
        let ask = self.ask(access, fresh, EXTRA_LIMIT);
        let Ok(more) = ask.set(set.ra.game_id) else {
            return;
        };
        set.boxart_url = more.boxart_url;
        set.title_url = more.title_url;
        set.screenshot_url = more.screenshot_url;
        set.players = more.players;
        set.median_beat = more.median_beat;
        set.median_complete = more.median_complete;
        let known: HashMap<_, _> = more.achievements.into_iter().map(|a| (a.id, a)).collect();
        for a in &mut set.achievements {
            let Some(more) = known.get(&a.id) else {
                continue;
            };
            a.unlocks = more.unlocks;
            a.rarity = a.rarity.or(more.rarity);
            if a.unlocked {
                a.unlocked_at = more.unlocked_at;
            }
        }
    }
}

/// The key in the parameters, or `None` to forget the one there is.
pub(super) fn key(mut p: Value) -> ApiResult<Option<WebKey>> {
    let bad = || ApiError::bad_request("enter your web API key");
    match p.get_mut("key").map(Value::take) {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => WebKey::new(Zeroizing::new(s)).map(Some).ok_or_else(bad),
        _ => Err(bad()),
    }
}

#[derive(Deserialize)]
pub(super) struct Fresh {
    #[serde(default)]
    pub(super) fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct UnlockParams {
    before: Option<i64>,
    #[serde(default)]
    fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct SetParams {
    game_id: u32,
    #[serde(default)]
    fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct DetailParams {
    id: u32,
    game_id: u32,
    #[serde(default)]
    fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct AchievementParams {
    id: u32,
    #[serde(default)]
    fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct CommentParams {
    id: u32,
    offset: Option<u32>,
    #[serde(default)]
    fresh: bool,
}

#[derive(Deserialize)]
pub(super) struct GameCommentParams {
    game_id: u32,
    offset: Option<u32>,
    #[serde(default)]
    fresh: bool,
}
