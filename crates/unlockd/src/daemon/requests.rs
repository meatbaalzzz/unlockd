//! The account, library and settings methods.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Instant;
use std::{fs, io};

use serde::Deserialize;
use serde_json::Value;
use unlockd_engine::{Engine, EngineError};
use unlockd_types::{
    Account, AchievementSet, Game, Kind, RaGame, Runner, Settings, Source, Status, Toast,
};

use super::{App, SavedLogin, State, no_such_game, now_ms, params, to_value};
use crate::error::{ApiError, ApiResult, Code};
use crate::library::{StoredGame, unverified};
use crate::paths::is_executable;
use crate::process::{lock, spawn_detached};
use crate::{VERSION, consoles, log, store, text};

impl App {
    pub(super) fn engine(&self) -> ApiResult<Arc<Engine>> {
        lock(&self.engine)
            .clone()
            .ok_or_else(|| ApiError::new(Code::Io, "the daemon is starting or stopping"))
    }

    pub(super) fn status(&self) -> Status {
        let st = lock(&self.state);
        Status {
            version: VERSION.into(),
            account: st.login.as_ref().map(|l| l.account.clone()),
            sessions: st.sessions.values().map(|s| st.session(s)).collect(),
            server: st.server,
            warnings: self.warnings.clone(),
        }
    }

    pub(super) fn login(&self, p: LoginParams) -> ApiResult<Account> {
        let username = p.username.trim();
        if username.is_empty() || p.password.is_empty() {
            return Err(ApiError::bad_request("enter a username and a password"));
        }
        let engine = self.engine()?;
        let _one_at_a_time = lock(&self.account);
        let (account, credentials) = engine.login(username, &p.password)?;
        let login = SavedLogin {
            username: credentials.username.clone(),
            token: credentials.token.clone(),
            account: account.clone(),
        };
        store::save(&self.paths.credentials(), &login, 0o600)?;
        lock(&self.state).login = Some(login);
        engine.set_credentials(Some(credentials));
        self.hub.emit("account.changed", &account);
        self.check_roms();
        Ok(account)
    }

    pub(super) fn logout(&self) -> ApiResult<()> {
        let engine = self.engine()?;
        let _one_at_a_time = lock(&self.account);
        self.forget_login(&engine)?;
        Ok(())
    }

    fn forget_login(&self, engine: &Engine) -> io::Result<()> {
        match fs::remove_file(self.paths.credentials()) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        if lock(&self.state).login.take().is_some() {
            engine.set_credentials(None);
            self.hub.emit("account.changed", &Value::Null);
        }
        Ok(())
    }

    /// Checks the saved token once per run, and picks up points earned elsewhere.
    pub(super) fn refresh_account(&self) {
        let Ok(engine) = self.engine() else { return };
        let _one_at_a_time = lock(&self.account);
        let Some(saved) = lock(&self.state).login.clone() else {
            return;
        };
        match engine.login_with_token(&saved.credentials()) {
            Ok(account) => self.update_account(|a| *a = account),
            Err(EngineError::AuthFailed(_)) => {
                log!("the saved login is no longer valid; log in again");
                if let Err(e) = self.forget_login(&engine) {
                    log!("warning: cannot delete the saved login: {e}");
                }
            }
            // Offline: keep the cached profile.
            Err(_) => {}
        }
    }

    pub(super) fn update_account(&self, change: impl FnOnce(&mut Account)) {
        let mut st = lock(&self.state);
        let Some(login) = &mut st.login else { return };
        let before = login.account.clone();
        change(&mut login.account);
        if login.account != before {
            if let Err(e) = store::save(&self.paths.credentials(), login, 0o600) {
                log!("warning: cannot save the account: {e}");
            }
            self.hub.emit("account.changed", &login.account);
        }
    }

    /// Saves the library and tells everyone.
    pub(super) fn library_changed(&self, st: &State) -> ApiResult<()> {
        self.hub.emit("library.changed", &st.games());
        store::save(&self.paths.library(), &st.library, 0o644)?;
        Ok(())
    }

    pub(super) fn library_changed_quietly(&self, st: &State) {
        if let Err(e) = self.library_changed(st) {
            log!("warning: cannot save the library: {e}");
        }
    }

    pub(super) fn add(&self, p: AddParams) -> ApiResult<Game> {
        let name = p.name.trim();
        if name.is_empty() {
            return Err(ApiError::bad_request("the game needs a name"));
        }
        let console = match p.console_id {
            Some(id) => Some(
                consoles::by_id(id).ok_or_else(|| ApiError::bad_request("unknown console id"))?,
            ),
            None => None,
        };
        let mut game = StoredGame::new(name.into(), Source::Manual);
        game.kind = p.kind.unwrap_or_default();
        game.console = console;
        if let Some(exe) = p.executable {
            let path = existing_file(&exe)?;
            let windows = path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
            game.runner = if windows {
                Runner::Proton
            } else {
                Runner::Native
            };
            game.executable = Some(exe);
        }
        if let Some(rom) = p.rom {
            existing_file(&rom)?;
            let checked = self.check_rom(game.console.as_ref().map(|c| c.id), unverified(&rom));
            checked.apply(&mut game);
        }
        let mut st = lock(&self.state);
        let id = game.id.clone();
        st.library.games.push(game);
        self.library_changed(&st)?;
        st.game(&id)
    }

    pub(super) fn link_rom(&self, p: LinkParams) -> ApiResult<Game> {
        existing_file(&p.path)?;
        let console = {
            let st = lock(&self.state);
            st.stored(&p.id)?.console.as_ref().map(|c| c.id)
        };
        let checked = self.check_rom(console, unverified(&p.path));
        let mut st = lock(&self.state);
        let game = st.library.get_mut(&p.id).ok_or_else(no_such_game)?;
        game.ra = None;
        checked.apply(game);
        self.library_changed(&st)?;
        st.game(&p.id)
    }

    pub(super) fn remove(&self, id: &str) -> ApiResult<()> {
        let mut st = lock(&self.state);
        st.library.remove(id).ok_or_else(no_such_game)?;
        self.library_changed(&st)
    }

    pub(super) fn launch(&self, id: &str) -> ApiResult<()> {
        let (executable, runner) = {
            let st = lock(&self.state);
            let g = st.stored(id)?;
            (g.executable.clone(), g.runner)
        };
        let executable = executable
            .map(PathBuf::from)
            .ok_or_else(|| ApiError::unsupported("this game has no program to start"))?;
        if runner != Runner::Native {
            return Err(ApiError::unsupported(
                "this is a Windows build; start it from its own launcher",
            ));
        }
        if !executable.is_file() {
            return Err(ApiError::not_found("the game's program no longer exists"));
        }
        if !is_executable(&executable) {
            return Err(ApiError::unsupported("the game's file is not a program"));
        }
        let mut cmd = Command::new(&executable);
        if let Some(dir) = executable.parent() {
            cmd.current_dir(dir);
        }
        let (weak, game_id, started) = (self.this.clone(), id.to_string(), Instant::now());
        spawn_detached(&mut cmd, move |_| {
            if let Some(app) = weak.upgrade() {
                app.game_exited(&game_id, started);
            }
        })?;
        let mut st = lock(&self.state);
        if let Some(g) = st.library.get_mut(id) {
            g.last_played = Some(now_ms());
            self.library_changed_quietly(&st);
        }
        Ok(())
    }

    /// Times games that never opened a session; sessions time themselves.
    fn game_exited(&self, id: &str, started: Instant) {
        let mut st = lock(&self.state);
        let had_session =
            st.is_live(id) || st.last_session.get(id).is_some_and(|end| *end >= started);
        let seconds = started.elapsed().as_secs();
        if had_session || seconds == 0 {
            return;
        }
        if let Some(g) = st.library.get_mut(id) {
            g.play_time += seconds;
            self.library_changed_quietly(&st);
        }
    }

    pub(super) fn achievements(&self, id: &str) -> ApiResult<AchievementSet> {
        let game = lock(&self.state).stored(id)?.clone();
        if lock(&self.state).login.is_none() {
            return Err(ApiError::new(
                Code::NotLoggedIn,
                "log in to RetroAchievements first",
            ));
        }
        let engine = self.engine()?;
        let game_id = match (&game.ra, &game.rom) {
            (Some(ra), _) => ra.game_id,
            (None, Some(rom)) => {
                let checked =
                    self.check_rom(game.console.as_ref().map(|c| c.id), unverified(&rom.path));
                let result = checked.ra_id.clone();
                let mut st = lock(&self.state);
                if let Some(g) = st.library.get_mut(id) {
                    checked.apply(g);
                    self.library_changed_quietly(&st);
                }
                result?.ok_or_else(|| {
                    ApiError::not_found("RetroAchievements does not know this ROM")
                })?
            }
            (None, None) => {
                return Err(ApiError::not_found(
                    "link the game's ROM to see its achievements",
                ));
            }
        };
        let set = engine.fetch_set(game_id)?;
        self.learn_ra(&mut lock(&self.state), id, &set.ra);
        Ok(set)
    }

    /// Records the official title and icon the first time they are seen.
    pub(super) fn learn_ra(&self, st: &mut State, id: &str, ra: &RaGame) {
        if let Some(g) = st.library.get_mut(id)
            && g.ra.as_ref() != Some(ra)
        {
            g.ra = Some(ra.clone());
            self.library_changed_quietly(st);
        }
    }

    pub(super) fn set_settings(&self, patch: Value) -> ApiResult<Settings> {
        if !patch.is_object() {
            return Err(ApiError::bad_request("expected an object with settings"));
        }
        let mut st = lock(&self.state);
        let mut merged = to_value(&st.settings)?;
        merge(&mut merged, patch);
        let mut new: Settings = params(merged)?;
        new.overlay.clamp();
        if new == st.settings {
            return Ok(new);
        }
        store::save(&self.paths.settings(), &new, 0o644)?;
        let old = std::mem::replace(&mut st.settings, new.clone());
        self.hub.emit("settings.changed", &new);
        drop(st);
        if old.overlay.enabled != new.overlay.enabled {
            self.overlay.enable(new.overlay.enabled);
        }
        if old.quiver != new.quiver {
            self.sync_quiver();
            self.watch_quiver();
        }
        Ok(new)
    }

    pub(super) fn preview(&self, p: Value) -> ApiResult<()> {
        let language = lock(&self.state).settings.language;
        let mut toast = to_value(text::preview(language))?;
        match p {
            Value::Null => {}
            Value::Object(_) => merge(&mut toast, p),
            _ => return Err(ApiError::bad_request("expected an object")),
        }
        self.overlay.preview(params::<Toast>(toast)?);
        Ok(())
    }
}

#[derive(Deserialize)]
pub(super) struct LoginParams {
    username: String,
    password: String,
}

#[derive(Deserialize)]
pub(super) struct AddParams {
    name: String,
    executable: Option<String>,
    rom: Option<String>,
    kind: Option<Kind>,
    console_id: Option<u32>,
}

#[derive(Deserialize)]
pub(super) struct LinkParams {
    id: String,
    path: String,
}

/// The daemon's working directory means nothing to a client, so paths must be absolute.
fn existing_file(path: &str) -> ApiResult<&Path> {
    let path = Path::new(path);
    if !path.is_absolute() {
        return Err(ApiError::bad_request("the path must be absolute"));
    }
    if !path.is_file() {
        return Err(ApiError::not_found("that file does not exist"));
    }
    Ok(path)
}

/// Applies a partial object on top of a complete one.
fn merge(base: &mut Value, patch: Value) {
    match (base, patch) {
        (Value::Object(base), Value::Object(patch)) => {
            for (k, v) in patch {
                merge(base.entry(k).or_insert(Value::Null), v);
            }
        }
        (base, patch) => *base = patch,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    pub(super) fn merge_is_deep_and_can_clear_values() {
        let mut base = json!({"a": {"b": 1, "c": 2}, "p": "x"});
        merge(&mut base, json!({"a": {"b": 3}, "p": null}));
        assert_eq!(base, json!({"a": {"b": 3, "c": 2}, "p": null}));
    }
}
