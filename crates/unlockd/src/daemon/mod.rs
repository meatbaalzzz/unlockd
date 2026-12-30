//! The daemon's state and every method of `docs/IPC.md`.
//!
//! Locking: `state` is never held while calling the engine, reading ROMs or using the
//! network. Events are emitted while it is held, so clients see them in order.

mod profile;
mod quiver_sync;
mod requests;
mod roms;
mod sessions;

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io;
use std::sync::mpsc::{channel, sync_channel};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant, SystemTime};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use unlockd_engine::web::{Web, WebKey};
use unlockd_engine::{Credentials, Engine, EngineConfig, SessionInfo};
use unlockd_types::{Account, Game, ServerState, Session, Settings};

use self::profile::{
    AchievementParams, CommentParams, DetailParams, Fresh, GameCommentParams, SetParams,
    UnlockParams,
};
use self::requests::LoginParams;
use crate::duck::Duck;
use crate::error::{ApiError, ApiResult, Code};
use crate::library::{Library, PortKey, StoredGame};
use crate::overlay::{self, Overlay};
use crate::paths::{Paths, private_dir};
use crate::process::{contain, lock, session_group, spawn_thread, spawn_vital};
use crate::server::{Conn, Handler, Hub, bind, serve};
use crate::watch::Watcher;
use crate::{VERSION, autostart, log, store};

/// `session.updated` is sent at most this often per session.
const UPDATE_INTERVAL: Duration = Duration::from_secs(1);

/// `credentials.json`. The profile is a cache, so the account also shows offline.
#[derive(Clone, Serialize, Deserialize)]
struct SavedLogin {
    username: String,
    token: String,
    account: Account,
    /// Files from before there was one, and players without one, do not have it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    web_key: Option<WebKey>,
}

impl SavedLogin {
    /// What clients may know: that there is a key.
    fn refresh_web_api(&mut self) {
        self.account.web_api = self.web_key.is_some();
    }

    fn credentials(&self) -> Credentials {
        Credentials {
            username: self.username.clone(),
            token: self.token.clone(),
        }
    }
}

struct LiveSession {
    info: SessionInfo,
    game_id: String,
    started: Instant,
    emitted: Instant,
    dirty: bool,
    announced: bool,
}

struct State {
    settings: Settings,
    library: Library,
    login: Option<SavedLogin>,
    server: ServerState,
    sessions: BTreeMap<String, LiveSession>,
    /// When a game last had a session, to avoid timing it twice.
    last_session: HashMap<String, Instant>,
    /// Games started from here, by the process group they run in.
    launched: HashMap<u32, String>,
    last_unlock: Option<Instant>,
    /// Games of closed sessions: an unlock may be confirmed after the port has gone.
    ended: HashMap<String, String>,
}

impl State {
    fn is_live(&self, game_id: &str) -> bool {
        self.sessions.values().any(|s| s.game_id == game_id)
    }

    fn view(&self, game: &StoredGame) -> Game {
        game.view(self.is_live(&game.id))
    }

    fn game(&self, id: &str) -> ApiResult<Game> {
        self.stored(id).map(|g| self.view(g))
    }

    fn stored(&self, id: &str) -> ApiResult<&StoredGame> {
        self.library.get(id).ok_or_else(no_such_game)
    }

    /// A port that was started from a game belongs to it, whatever it calls itself.
    fn match_port(&self, session_id: &str, port: &PortKey) -> Option<&StoredGame> {
        session_group(session_id)
            .and_then(|group| self.launched.get(&group))
            .and_then(|id| self.library.get(id))
            .filter(|g| g.accepts(port))
            .or_else(|| self.library.match_port(port))
    }

    fn games(&self) -> Vec<Game> {
        self.library.games.iter().map(|g| self.view(g)).collect()
    }

    fn session(&self, s: &LiveSession) -> Session {
        Session {
            id: s.info.port.session_id.clone(),
            game: self.library.get(&s.game_id).map(|g| self.view(g)),
            port_name: s.info.port.port_name.clone(),
            port_version: s.info.port.port_version.clone(),
            state: s.info.state,
            message: s.info.message.clone(),
            ra: s.info.ra.clone(),
            frames: s.info.frames,
            dropped_frames: s.info.dropped_frames,
            unlocked: s.info.unlocked,
            total: s.info.total,
            challenges: s.info.challenges.clone(),
            started_at: s.info.started_at,
        }
    }
}

fn no_such_game() -> ApiError {
    ApiError::not_found("there is no game with that id")
}

#[derive(Default)]
struct Checker {
    running: bool,
    again: bool,
}

pub struct App {
    this: Weak<App>,
    paths: Paths,
    /// Problems found at start-up, shown in `daemon.status`.
    warnings: Vec<String>,
    hub: Arc<Hub>,
    state: Mutex<State>,
    /// `None` before start-up has finished and once the daemon is stopping.
    engine: Mutex<Option<Arc<Engine>>>,
    /// Apart from the engine, so that nothing a game needs ever waits for it.
    web: Web,
    /// Unlocks (game and achievement) the server may not have had when `web` last asked.
    unsettled: Mutex<Vec<(Option<u32>, u32)>>,
    overlay: Overlay,
    duck: Duck,
    watcher: OnceLock<Watcher>,
    checker: Mutex<Checker>,
    /// Serialises logins and logouts, which touch the network, the disk and the engine.
    account: Mutex<()>,
    quit: signal_hook::iterator::Handle,
}

/// Runs until SIGTERM, SIGINT or `daemon.shutdown`.
pub fn run() -> io::Result<()> {
    let paths = Paths::from_env()?;
    private_dir(&paths.runtime)?;
    let _instance = instance_lock(&paths)?;
    let mut signals = signal_hook::iterator::Signals::new([
        signal_hook::consts::SIGTERM,
        signal_hook::consts::SIGINT,
    ])?;

    let mut warnings = Vec::new();
    let mut settings: Settings = store::load(&paths.settings(), &mut warnings)?.unwrap_or_default();
    settings.overlay.clamp();
    let mut login: Option<SavedLogin> = store::load_secret(&paths.credentials(), &mut warnings)?;
    if let Some(login) = &mut login {
        login.refresh_web_api();
    }
    let state = State {
        library: store::load(&paths.library(), &mut warnings)?.unwrap_or_default(),
        login,
        server: ServerState::Unknown,
        sessions: BTreeMap::new(),
        last_session: HashMap::new(),
        launched: HashMap::new(),
        last_unlock: None,
        ended: HashMap::new(),
        settings,
    };
    let hub = Arc::new(Hub::default());
    let overlay = Overlay::start(
        overlay::Config::from_env(),
        hub.clone(),
        state.settings.overlay.enabled,
    )?;
    let duck = Duck::start()?;
    let credentials = state.login.as_ref().map(SavedLogin::credentials);
    let host = std::env::var("UNLOCKD_RA_HOST")
        .ok()
        .filter(|h| !h.is_empty());
    let user_agent = format!("Unlockd/{VERSION}");
    let engine_error = |e| io::Error::other(format!("cannot start the engine: {e}"));
    let web = Web::new(host.as_deref(), &user_agent).map_err(engine_error)?;
    let app = Arc::new_cyclic(|this| App {
        this: this.clone(),
        paths,
        warnings,
        hub,
        state: Mutex::new(state),
        engine: Mutex::default(),
        web,
        unsettled: Mutex::default(),
        overlay,
        duck,
        watcher: OnceLock::new(),
        checker: Mutex::default(),
        account: Mutex::default(),
        quit: signals.handle(),
    });

    let (events_tx, events_rx) = channel();
    let resolver = app.this.clone();
    let engine = Engine::start(
        EngineConfig {
            ports_dir: app.paths.ports(),
            host,
            user_agent,
            credentials,
            resolve_rom: Arc::new(move |port| {
                let app = resolver.upgrade()?;
                contain(|| app.hash_for_port(port)).flatten()
            }),
        },
        events_tx,
    )
    .map_err(engine_error)?;
    *lock(&app.engine) = Some(Arc::new(engine));

    let (done_tx, done_rx) = sync_channel::<()>(1);
    let a = app.clone();
    spawn_vital("events", move || {
        a.run_events(&events_rx);
        drop(done_tx);
    })?;
    let weak = app.this.clone();
    let watcher = Watcher::start(move || {
        if let Some(app) = weak.upgrade() {
            app.sync_quiver();
        }
    });
    match watcher {
        Ok(w) => drop(app.watcher.set(w)),
        Err(e) => log!("warning: cannot watch Quiver: {e}"),
    }

    let listener = bind(&app.paths.socket())?;
    let (hub, handler) = (app.hub.clone(), app.clone());
    spawn_vital("accept", move || serve(&listener, &hub, &handler))?;
    log!("unlockd {VERSION} is ready");

    let a = app.clone();
    spawn_thread("startup", move || {
        contain(|| a.refresh_account());
        contain(|| a.sync_quiver());
        contain(|| a.watch_quiver());
        a.check_roms();
    })?;

    let _ = signals.forever().next();
    log!("stopping");
    app.stop(&done_rx);
    Ok(())
}

fn instance_lock(paths: &Paths) -> io::Result<File> {
    let file = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(paths.lock())?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(fs::TryLockError::WouldBlock) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "another unlockd is already running",
        )),
        Err(fs::TryLockError::Error(e)) => Err(e),
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn params<T: DeserializeOwned>(v: Value) -> ApiResult<T> {
    let v = if v.is_null() { json!({}) } else { v };
    serde_json::from_value(v).map_err(|e| ApiError::bad_request(format!("invalid parameters: {e}")))
}

fn to_value(v: impl Serialize) -> ApiResult<Value> {
    // Through text, because to_value turns an f32 of 0.95 into 0.949999988079071.
    serde_json::to_string(&v)
        .and_then(|text| serde_json::from_str(&text))
        .map_err(|e| ApiError::new(Code::Io, e.to_string()))
}

#[derive(Deserialize)]
struct Id {
    id: String,
}

impl Handler for App {
    fn call(&self, conn: &Arc<Conn>, method: &str, p: Value) -> ApiResult<Value> {
        match method {
            "daemon.status" => to_value(self.status()),
            "daemon.shutdown" => {
                self.quit.close();
                Ok(Value::Null)
            }
            "account.login" => to_value(self.login(LoginParams::new(p)?)?),
            "account.logout" => self.logout().map(|()| Value::Null),
            "account.set_web_key" => to_value(self.set_web_key(profile::key(p)?)?),
            "profile.get" => to_value(self.profile(params::<Fresh>(p)?)?),
            "profile.games" => to_value(self.profile_games(params::<Fresh>(p)?)?),
            "profile.unlocks" => to_value(self.unlocks(params::<UnlockParams>(p)?)?),
            "ra.set" => to_value(self.ra_set(params::<SetParams>(p)?)?),
            "achievement.detail" => to_value(self.detail(params::<DetailParams>(p)?)?),
            "achievement.recent" => to_value(self.recent(params::<AchievementParams>(p)?)?),
            "achievement.comments" => to_value(self.comments(params::<CommentParams>(p)?)?),
            "ra.comments" => to_value(self.game_comments(params::<GameCommentParams>(p)?)?),
            "ra.masters" => to_value(self.masters(params::<SetParams>(p)?)?),
            "achievement.week" => to_value(self.week(params::<Fresh>(p)?)?),
            "library.list" => to_value(lock(&self.state).games()),
            "library.add" => to_value(self.add(params(p)?)?),
            "library.link_rom" => to_value(self.link_rom(params(p)?)?),
            "library.remove" => self.remove(&params::<Id>(p)?.id).map(|()| Value::Null),
            "library.launch" => self.launch(&params::<Id>(p)?.id).map(|()| Value::Null),
            "game.achievements" => {
                let Fresh { fresh } = params(p.clone())?;
                to_value(self.achievements(&params::<Id>(p)?.id, fresh)?)
            }
            "quiver.detect" => to_value(self.detect_quiver(params(p)?)),
            "quiver.import" => to_value(self.import_quiver(params(p)?)?),
            "settings.get" => to_value(&lock(&self.state).settings),
            "settings.set" => to_value(self.set_settings(p)?),
            "overlay.preview" => self.preview(p).map(|()| Value::Null),
            "overlay.preview_challenge" => {
                self.preview_challenge();
                Ok(Value::Null)
            }
            "overlay.sounding" => {
                self.sounding(params(p)?);
                Ok(Value::Null)
            }
            "autostart.get" => to_value(autostart::get()),
            "autostart.set" => {
                #[derive(Deserialize)]
                struct P {
                    enabled: bool,
                }
                to_value(autostart::set(params::<P>(p)?.enabled)?)
            }
            "events.subscribe" => {
                self.hub.subscribe(conn);
                self.overlay.subscribed(conn.clone());
                Ok(Value::Null)
            }
            _ => Err(ApiError::bad_request("unknown method")),
        }
    }
}
