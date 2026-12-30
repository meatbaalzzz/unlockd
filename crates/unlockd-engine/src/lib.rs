//! Evaluates RetroAchievements sets against memory published by PC ports.

mod http;
#[cfg(feature = "mock")]
pub mod mock;
mod port;
mod rc;
mod session;
mod supervisor;
pub mod web;

use std::collections::HashMap;
use std::fmt;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use unlockd_types::{
    Account, Achievement, AchievementSet, Challenge, RaGame, ServerState, SessionState,
};

use http::Http;
use session::Msg;
use supervisor::Supervisor;

#[derive(Clone, PartialEq, Eq)]
pub struct Credentials {
    pub username: String,
    pub token: String,
}

impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Credentials")
            .field("username", &self.username)
            .field("token", &"<redacted>")
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortInfo {
    pub session_id: String,
    pub port_id: String,
    pub port_name: String,
    pub port_version: String,
    pub console_id: u32,
    pub rom_hash: Option<String>,
}

/// Returns a RetroAchievements hash for a port that did not publish one.
pub type RomResolver = Arc<dyn Fn(&PortInfo) -> Option<String> + Send + Sync>;

#[derive(Clone)]
pub struct EngineConfig {
    pub ports_dir: PathBuf,
    /// Server base URL; `None` means the official one.
    pub host: Option<String>,
    pub user_agent: String,
    pub credentials: Option<Credentials>,
    pub resolve_rom: RomResolver,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionInfo {
    pub port: PortInfo,
    pub hash: Option<String>,
    pub state: SessionState,
    pub message: Option<String>,
    pub ra: Option<RaGame>,
    pub frames: u64,
    pub dropped_frames: u64,
    pub unlocked: u32,
    pub total: u32,
    /// What the player is in the middle of, oldest first.
    pub challenges: Vec<Challenge>,
    /// Milliseconds since the Unix epoch.
    pub started_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum EngineEvent {
    SessionStarted(SessionInfo),
    SessionUpdated(SessionInfo),
    SessionEnded(SessionInfo),
    Unlocked {
        session_id: String,
        achievement: Achievement,
    },
    GameCompleted {
        session_id: String,
        ra: RaGame,
    },
    Server(ServerState),
}

#[derive(Debug)]
pub enum EngineError {
    AuthFailed(String),
    Network(String),
    NotFound(String),
    Io(std::io::Error),
    Unsupported(String),
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::AuthFailed(m) => write!(f, "authentication failed: {m}"),
            Self::Network(m) => write!(f, "network error: {m}"),
            Self::NotFound(m) => write!(f, "not found: {m}"),
            Self::Io(e) => write!(f, "I/O error: {e}"),
            Self::Unsupported(m) => write!(f, "unsupported: {m}"),
        }
    }
}

impl std::error::Error for EngineError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(e) => Some(e),
            _ => None,
        }
    }
}

impl From<std::io::Error> for EngineError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

/// State shared by the engine, its supervisor and its sessions.
struct Shared {
    ports_dir: PathBuf,
    resolve_rom: RomResolver,
    http: Arc<Http>,
    events: Sender<EngineEvent>,
    credentials: Mutex<Option<Credentials>>,
    sessions: Mutex<HashMap<String, Entry>>,
    /// Unlocks that sessions gave up on when the engine shut down.
    abandoned: AtomicU32,
    stopping: AtomicBool,
    /// Wakes the supervisor.
    wake: File,
}

struct Entry {
    inbox: Sender<Msg>,
    /// `None` once the port is gone and only unlocks are left to deliver.
    info: Option<SessionInfo>,
    /// Unlocks the server does not have yet.
    undelivered: u32,
}

enum Room {
    Free,
    /// This port already has its session.
    Taken,
    Full,
}

impl Shared {
    /// Sessions that only have unlocks left to deliver do not take up room: there may be many
    /// after playing without a connection.
    fn room(&self, id: &str, limit: usize) -> Room {
        let sessions = self.sessions.lock().unwrap();
        if sessions.contains_key(id) {
            Room::Taken
        } else if sessions.values().filter(|e| e.info.is_some()).count() >= limit {
            Room::Full
        } else {
            Room::Free
        }
    }

    fn register(&self, inbox: Sender<Msg>, info: SessionInfo) {
        let entry = Entry {
            inbox,
            info: Some(info.clone()),
            undelivered: 0,
        };
        let mut sessions = self.sessions.lock().unwrap();
        sessions.insert(info.port.session_id, entry);
    }

    fn set_undelivered(&self, id: &str, count: u32) {
        if let Some(entry) = self.sessions.lock().unwrap().get_mut(id) {
            entry.undelivered = count;
        }
    }

    fn publish(&self, info: &SessionInfo) {
        if let Some(entry) = self.sessions.lock().unwrap().get_mut(&info.port.session_id) {
            entry.info = Some(info.clone());
        }
    }

    fn retire(&self, id: &str) {
        if let Some(entry) = self.sessions.lock().unwrap().get_mut(id) {
            entry.info = None;
        }
        self.wake();
    }

    /// `lost` unlocks will never be delivered.
    fn forget(&self, id: &str, lost: u32) {
        let mut sessions = self.sessions.lock().unwrap();
        self.abandoned.fetch_add(lost, Ordering::Relaxed);
        sessions.remove(id);
    }

    fn wake(&self) {
        let _ = (&self.wake).write_all(&1u64.to_ne_bytes());
    }

    fn broadcast(&self, msg: impl Fn() -> Msg) {
        for entry in self.sessions.lock().unwrap().values() {
            let _ = entry.inbox.send(msg());
        }
    }
}

/// Dropping the engine shuts it down.
pub struct Engine {
    shared: Arc<Shared>,
    supervisor: Option<JoinHandle<()>>,
}

impl Engine {
    pub fn start(cfg: EngineConfig, events: Sender<EngineEvent>) -> Result<Engine, EngineError> {
        let http = Http::new(cfg.host.as_deref(), &cfg.user_agent, events.clone())?;
        let shared = Arc::new(Shared {
            ports_dir: cfg.ports_dir,
            resolve_rom: cfg.resolve_rom,
            http: Arc::new(http),
            events,
            credentials: Mutex::new(cfg.credentials),
            sessions: Mutex::new(HashMap::new()),
            abandoned: AtomicU32::new(0),
            stopping: AtomicBool::new(false),
            wake: supervisor::event_fd()?,
        });
        let supervisor = Supervisor::new(Arc::clone(&shared))?;
        Ok(Engine {
            shared,
            supervisor: Some(std::thread::spawn(move || supervisor.run())),
        })
    }

    /// Blocks on the network. Does not change the credentials the sessions use; pass the
    /// result to [`Engine::set_credentials`].
    pub fn login(
        &self,
        username: &str,
        password: &str,
    ) -> Result<(Account, Credentials), EngineError> {
        self.sign_in(username, Some(password), None)
    }

    /// Blocks on the network. Checks a stored token and refreshes the account's data.
    pub fn login_with_token(&self, c: &Credentials) -> Result<Account, EngineError> {
        self.sign_in(&c.username, None, Some(&c.token))
            .map(|(account, _)| account)
    }

    fn sign_in(
        &self,
        username: &str,
        password: Option<&str>,
        token: Option<&str>,
    ) -> Result<(Account, Credentials), EngineError> {
        let http = &self.shared.http;
        let request = rc::login_request(&http.host, username, password, token)?;
        let user = rc::parse_login(&http.send(request))?;
        Ok((
            Account {
                username: user.username.clone(),
                display_name: user.display_name,
                avatar_url: user.avatar_url,
                points: user.score,
                softcore_points: user.score_softcore,
                web_api: false,
            },
            Credentials {
                username: user.username,
                token: user.token,
            },
        ))
    }

    /// Sessions in progress log in, switch account or stop evaluating accordingly. Calling it
    /// again with the same value also makes sessions that could not start try again.
    pub fn set_credentials(&self, c: Option<Credentials>) {
        *self.shared.credentials.lock().unwrap() = c;
        self.shared.broadcast(|| Msg::Credentials);
    }

    pub fn sessions(&self) -> Vec<SessionInfo> {
        let sessions = self.shared.sessions.lock().unwrap();
        let mut list: Vec<_> = sessions.values().filter_map(|e| e.info.clone()).collect();
        list.sort_by_key(|s| s.started_at);
        list
    }

    /// Blocks on the network. `None` means RetroAchievements does not know the hash.
    pub fn resolve_hash(&self, hash: &str) -> Result<Option<u32>, EngineError> {
        let http = &self.shared.http;
        rc::parse_resolve_hash(&http.send(rc::resolve_hash_request(&http.host, hash)?))
    }

    /// Blocks on the network. For browsing while not playing: RetroAchievements does not
    /// see a play session. The server does not date these unlocks, so `unlocked_at` is `None`.
    pub fn fetch_set(&self, game_id: u32) -> Result<AchievementSet, EngineError> {
        let http = &self.shared.http;
        let credentials = self.shared.credentials.lock().unwrap().clone();
        let c = credentials.ok_or_else(|| EngineError::AuthFailed("not logged in".into()))?;
        let request = rc::game_sets_request(&http.host, &c, game_id)?;
        // The answer carries trigger logic. It is freed at the end of this statement; only
        // display data comes out of the parser.
        let (ra, mut achievements) = rc::parse_game_sets(&http.send(request))?;
        let request = rc::unlocks_request(&http.host, &c, game_id)?;
        let unlocks = rc::parse_unlocks(&http.send(request))?;

        let (mut total_points, mut earned_points, mut unlocked) = (0, 0, 0);
        for a in &mut achievements {
            total_points += a.points;
            a.unlocked = unlocks.contains(&a.id);
            if a.unlocked {
                earned_points += a.points;
                unlocked += 1;
            }
        }
        Ok(AchievementSet {
            ra,
            boxart_url: None,
            title_url: None,
            screenshot_url: None,
            achievements,
            total_points,
            earned_points,
            unlocked,
            players: None,
            median_beat: None,
            median_complete: None,
        })
    }

    /// Unlocks shown to the player that the server does not have yet, also from games that
    /// were closed since. They exist in memory only: after [`Engine::stop`], what is left here
    /// is lost.
    pub fn pending_unlocks(&self) -> u32 {
        let sessions = self.shared.sessions.lock().unwrap();
        let waiting: u32 = sessions.values().map(|e| e.undelivered).sum();
        waiting + self.shared.abandoned.load(Ordering::Relaxed)
    }

    /// Ends every session. Waits a few seconds at most for unlocks already being sent, and
    /// returns how many could not be delivered.
    pub fn stop(&mut self) -> u32 {
        self.shared.stopping.store(true, Ordering::Relaxed);
        self.shared.wake();
        if let Some(supervisor) = self.supervisor.take() {
            let _ = supervisor.join();
        }
        self.pending_unlocks()
    }

    /// [`Engine::stop`] for callers that do not need the count.
    pub fn shutdown(mut self) {
        self.stop();
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.stop();
    }
}

/// RetroAchievements hash of a game file.
pub fn hash_rom(console_id: u32, path: &Path) -> Result<String, EngineError> {
    rc::hash_file(console_id, path)
}

/// Console of a game file, or `None` when the file fits more than one.
pub fn guess_console(path: &Path) -> Option<u32> {
    rc::guess_console(path)
}
