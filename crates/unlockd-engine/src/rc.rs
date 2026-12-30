//! Safe wrapper over the rcheevos shim.
//!
//! `rc_client` is only ever touched from the thread that owns the [`Client`]. Its callbacks
//! do nothing but record what happened in [`Shared`], and the owner drains that afterwards
//! with [`Client::take`]. No callback re-enters rcheevos.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use rcheevos_sys as sys;
use unlockd_types::{Achievement, AchievementType, Challenge, RaGame};

use crate::port::Snapshot;
use crate::{Credentials, EngineError};

pub struct Request {
    pub id: u64,
    pub url: String,
    pub body: String,
    pub content_type: String,
}

/// Requests carry a password or a token.
impl Drop for Request {
    fn drop(&mut self) {
        wipe(&mut std::mem::take(&mut self.body).into_bytes());
    }
}

/// What the server answered. Status 0 means nothing useful arrived and the body says why.
pub struct Response {
    pub status: u16,
    /// Ends in an extra 0, which rcheevos looks for.
    body: Vec<u8>,
}

impl Response {
    pub fn new(status: u16, body: &[u8]) -> Response {
        let mut response = Response::with_capacity(status, body.len());
        response.append(body);
        response
    }

    pub fn with_capacity(status: u16, length: usize) -> Response {
        let mut body = Vec::with_capacity(length + 1);
        body.push(0);
        Response { status, body }
    }

    pub fn append(&mut self, bytes: &[u8]) {
        self.body.pop();
        let needed = self.body.len() + bytes.len() + 1;
        if needed > self.body.capacity() {
            // Not left to Vec, which would free the old buffer without clearing it.
            let mut larger = Vec::with_capacity(needed.max(self.body.len() * 2));
            larger.extend_from_slice(&self.body);
            wipe(&mut self.body);
            self.body = larger;
        }
        self.body.extend_from_slice(bytes);
        self.body.push(0);
    }

    pub fn bytes(&self) -> &[u8] {
        &self.body[..self.body.len() - 1]
    }

    pub fn is_json(&self) -> bool {
        self.body.starts_with(b"{")
    }

    /// The arguments the shim takes.
    fn parts(&self) -> (c_int, *const c_char, usize) {
        let status = match self.status {
            0 => sys::UNL_STATUS_NO_RESPONSE,
            s => c_int::from(s),
        };
        (status, self.body.as_ptr().cast(), self.body.len() - 1)
    }
}

/// Answers carry tokens and achievement logic.
impl Drop for Response {
    fn drop(&mut self) {
        wipe(&mut self.body);
    }
}

/// Clears memory that is about to be freed.
pub fn wipe(bytes: &mut [u8]) {
    unsafe { libc::explicit_bzero(bytes.as_mut_ptr().cast(), bytes.len()) };
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    Network,
    Auth,
    NotFound,
    Server,
    WrongConsole,
}

/// The text is always ours, never the server's.
pub type Outcome = Result<(), (Failure, String)>;

pub enum Output {
    Request(Request),
    LoggedIn(Outcome),
    Loaded(Outcome),
    Unlocked(Achievement),
    ChallengeShown(Challenge),
    ChallengeHidden(u32),
    /// Text the server wants the player to see, such as an unknown client warning.
    Notice(String),
    Completed,
    /// The server refused an unlock for good.
    Refused(String),
}

struct Pending {
    reply: *mut c_void,
    /// The achievement, if this request reports an unlock.
    award: Option<u32>,
}

#[derive(Default)]
struct Shared {
    memory: RefCell<Snapshot>,
    output: RefCell<Vec<Output>>,
    pending: RefCell<HashMap<u64, Pending>>,
    /// Unlocks the server has neither confirmed nor refused.
    undelivered: RefCell<HashSet<u32>>,
}

pub struct Client {
    raw: *mut sys::unl_client,
    shared: Box<Shared>,
}

// The raw pointers belong to this client alone and rcheevos has no thread affinity, so the
// client can move to another thread as a whole.
unsafe impl Send for Client {}

fn text(p: *const c_char) -> String {
    if p.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned()
}

fn optional(p: *const c_char) -> Option<String> {
    Some(text(p)).filter(|s| !s.is_empty())
}

fn c_string(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap_or_default()
}

/// A password or token on its way to C.
struct Secret(CString);

impl Secret {
    fn new(s: &str) -> Secret {
        // Allocated once at its final size, so that no copy is left behind.
        let mut bytes = Vec::with_capacity(s.len() + 1);
        bytes.extend(s.bytes().take_while(|b| *b != 0));
        Secret(CString::new(bytes).unwrap_or_default())
    }

    fn as_ptr(&self) -> *const c_char {
        self.0.as_ptr()
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        wipe(&mut std::mem::take(&mut self.0).into_bytes());
    }
}

fn failure(code: c_int) -> Failure {
    match code {
        sys::UNL_NETWORK => Failure::Network,
        sys::UNL_AUTH => Failure::Auth,
        sys::UNL_NOT_FOUND => Failure::NotFound,
        sys::UNL_WRONG_CONSOLE => Failure::WrongConsole,
        _ => Failure::Server,
    }
}

unsafe fn achievement(a: &sys::unl_achievement) -> Achievement {
    Achievement {
        id: a.id,
        title: text(a.title),
        description: text(a.description),
        points: a.points,
        badge_url: text(a.badge_url),
        badge_locked_url: text(a.badge_locked_url),
        unlocked: a.unlock_time > 0,
        unlocked_at: (a.unlock_time > 0).then(|| a.unlock_time.saturating_mul(1000)),
        // rcheevos reports 100 when the server sent no rarity.
        rarity: (a.rarity < 100.0).then_some(a.rarity),
        unlocks: None,
        kind: match a.kind {
            1 => Some(AchievementType::Missable),
            2 => Some(AchievementType::Progression),
            3 => Some(AchievementType::Win),
            _ => None,
        },
    }
}

extern "C" fn on_read(ud: *mut c_void, address: u32, buffer: *mut u8, size: u32) -> u32 {
    let shared = unsafe { &*ud.cast::<Shared>() };
    let out = unsafe { std::slice::from_raw_parts_mut(buffer, size as usize) };
    shared.memory.borrow().read(address, out) as u32
}

extern "C" fn on_request(
    ud: *mut c_void,
    url: *const c_char,
    body: *const c_char,
    content_type: *const c_char,
    reply: *mut c_void,
) {
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    let shared = unsafe { &*ud.cast::<Shared>() };
    let request = Request {
        id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
        url: text(url),
        body: text(body),
        content_type: text(content_type),
    };
    let award = request
        .body
        .strip_prefix("r=awardachievement&")
        .and_then(|p| p.split('&').find_map(|p| p.strip_prefix("a=")))
        .and_then(|id| id.parse().ok());
    shared.undelivered.borrow_mut().extend(award);
    let pending = Pending { reply, award };
    shared.pending.borrow_mut().insert(request.id, pending);
    shared.output.borrow_mut().push(Output::Request(request));
}

extern "C" fn on_event(
    ud: *mut c_void,
    event: c_int,
    a: *const sys::unl_achievement,
    message: *const c_char,
) {
    let shared = unsafe { &*ud.cast::<Shared>() };
    let output = match event {
        sys::UNL_EVENT_UNLOCKED => {
            let mut a = unsafe { achievement(&*a) };
            if a.id >= unsafe { sys::unl_first_notice_id() } {
                Output::Notice(format!("{}. {}", a.title, a.description))
            } else {
                a.unlocked = true;
                Output::Unlocked(a)
            }
        }
        sys::UNL_EVENT_CHALLENGE_SHOWN => {
            let a = unsafe { &*a };
            Output::ChallengeShown(Challenge {
                id: a.id,
                title: text(a.title),
                description: text(a.description),
                badge_url: text(a.badge_url),
            })
        }
        sys::UNL_EVENT_CHALLENGE_HIDDEN => Output::ChallengeHidden(unsafe { (*a).id }),
        sys::UNL_EVENT_COMPLETED => Output::Completed,
        sys::UNL_EVENT_REFUSED => Output::Refused(text(message)),
        _ => return,
    };
    shared.output.borrow_mut().push(output);
}

extern "C" fn on_done(ud: *mut c_void, what: c_int, result: c_int, message: *const c_char) {
    let shared = unsafe { &*ud.cast::<Shared>() };
    let outcome = match result {
        sys::UNL_OK => Ok(()),
        // Only happens while this client is being torn down.
        sys::UNL_ABORTED => return,
        code => Err((failure(code), text(message))),
    };
    shared
        .output
        .borrow_mut()
        .push(if what == sys::UNL_DONE_LOGIN {
            Output::LoggedIn(outcome)
        } else {
            Output::Loaded(outcome)
        });
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Summary {
    pub total: u32,
    pub unlocked: u32,
    pub unsupported: u32,
}

impl Client {
    pub fn new(host: &str, memory: Snapshot) -> Client {
        let shared = Box::new(Shared {
            memory: RefCell::new(memory),
            ..Shared::default()
        });
        let callbacks = sys::unl_callbacks {
            read_memory: on_read,
            request: on_request,
            event: on_event,
            done: on_done,
        };
        let ud = std::ptr::from_ref(&*shared).cast_mut().cast();
        let raw = unsafe { sys::unl_client_new(c_string(host).as_ptr(), &callbacks, ud) };
        assert!(!raw.is_null(), "out of memory");
        Client { raw, shared }
    }

    pub fn login(&mut self, c: &Credentials) {
        let (user, token) = (c_string(&c.username), Secret::new(&c.token));
        unsafe { sys::unl_client_login(self.raw, user.as_ptr(), token.as_ptr()) };
    }

    pub fn load(&mut self, hash: &str, console_id: u32) {
        unsafe { sys::unl_client_load(self.raw, c_string(hash).as_ptr(), console_id) };
    }

    /// Makes `snapshot` the memory rcheevos sees and hands back the previous one.
    pub fn swap_memory(&mut self, snapshot: &mut Snapshot) {
        std::mem::swap(&mut *self.shared.memory.borrow_mut(), snapshot);
    }

    pub fn frame(&mut self) {
        unsafe { sys::unl_client_frame(self.raw) };
    }

    pub fn idle(&mut self) {
        unsafe { sys::unl_client_idle(self.raw) };
    }

    pub fn reset(&mut self) {
        unsafe { sys::unl_client_reset(self.raw) };
    }

    /// Delivers an answer. Answers to another client's requests are ignored.
    pub fn respond(&mut self, id: u64, response: &Response) {
        let (status, body, length) = response.parts();
        self.reply(id, status, body, length);
    }

    fn reply(&mut self, id: u64, status: c_int, body: *const c_char, length: usize) {
        let Some(pending) = self.shared.pending.borrow_mut().remove(&id) else {
            return;
        };
        let settled = unsafe { sys::unl_client_reply(pending.reply, status, body, length) } != 0;
        if let (true, Some(id)) = (settled, pending.award) {
            self.shared.undelivered.borrow_mut().remove(&id);
        }
    }

    pub fn take(&mut self) -> Vec<Output> {
        self.shared.output.take()
    }

    /// Unlock requests waiting for an answer right now.
    pub fn awards_in_flight(&self) -> bool {
        self.shared
            .pending
            .borrow()
            .values()
            .any(|p| p.award.is_some())
    }

    /// Unlocks the server does not have yet, including those waiting for a retry.
    pub fn undelivered(&self) -> u32 {
        self.shared.undelivered.borrow().len() as u32
    }

    pub fn summary(&self) -> Summary {
        let mut s = Summary::default();
        unsafe {
            sys::unl_client_summary(self.raw, &mut s.total, &mut s.unlocked, &mut s.unsupported);
        }
        s
    }

    pub fn game(&self) -> Option<RaGame> {
        let mut g = sys::unl_game {
            id: 0,
            title: std::ptr::null(),
            icon_url: std::ptr::null(),
        };
        (unsafe { sys::unl_client_game(self.raw, &mut g) } != 0).then(|| RaGame {
            game_id: g.id,
            title: text(g.title),
            icon_url: optional(g.icon_url),
        })
    }

    #[cfg(test)]
    fn hardcore(&self) -> bool {
        unsafe { sys::unl_client_hardcore(self.raw) != 0 }
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        // rcheevos frees a request's state only when it gets an answer, and an answer that
        // arrived after the client was freed would write to dead memory. Answer them all now.
        loop {
            let next = self.shared.pending.borrow().keys().next().copied();
            let Some(id) = next else { break };
            let why = c"Cancelled";
            self.reply(
                id,
                sys::UNL_STATUS_CANCELLED,
                why.as_ptr(),
                why.count_bytes(),
            );
        }
        unsafe { sys::unl_client_free(self.raw) };
    }
}

pub fn user_agent_clause() -> String {
    let mut buffer = [0 as c_char; 64];
    unsafe { sys::unl_user_agent(buffer.as_mut_ptr(), buffer.len()) };
    text(buffer.as_ptr())
}

// ---- stateless requests ----

/// Builds a request for `send` to deliver and copies it out of rcheevos' memory.
fn build(raw: *mut sys::unl_request) -> Result<Request, EngineError> {
    if raw.is_null() {
        return Err(EngineError::Unsupported("incomplete request".into()));
    }
    unsafe {
        let request = Request {
            id: 0,
            url: text(sys::unl_request_url(raw)),
            body: text(sys::unl_request_body(raw)),
            content_type: text(sys::unl_request_content_type(raw)),
        };
        sys::unl_request_free(raw);
        Ok(request)
    }
}

pub fn login_request(
    host: &str,
    username: &str,
    password: Option<&str>,
    token: Option<&str>,
) -> Result<Request, EngineError> {
    let (host, username) = (c_string(host), c_string(username));
    let (password, token) = (password.map(Secret::new), token.map(Secret::new));
    let ptr = |s: &Option<Secret>| s.as_ref().map_or(std::ptr::null(), |s| s.as_ptr());
    build(unsafe {
        sys::unl_request_login(
            host.as_ptr(),
            username.as_ptr(),
            ptr(&password),
            ptr(&token),
        )
    })
}

pub fn resolve_hash_request(host: &str, hash: &str) -> Result<Request, EngineError> {
    let (host, hash) = (c_string(host), c_string(hash));
    build(unsafe { sys::unl_request_resolve_hash(host.as_ptr(), hash.as_ptr()) })
}

pub fn game_sets_request(
    host: &str,
    c: &Credentials,
    game_id: u32,
) -> Result<Request, EngineError> {
    let (host, user, token) = (c_string(host), c_string(&c.username), Secret::new(&c.token));
    build(unsafe {
        sys::unl_request_game_sets(host.as_ptr(), user.as_ptr(), token.as_ptr(), game_id)
    })
}

pub fn unlocks_request(host: &str, c: &Credentials, game_id: u32) -> Result<Request, EngineError> {
    let (host, user, token) = (c_string(host), c_string(&c.username), Secret::new(&c.token));
    build(unsafe {
        sys::unl_request_unlocks(host.as_ptr(), user.as_ptr(), token.as_ptr(), game_id)
    })
}

pub struct User {
    pub username: String,
    pub display_name: String,
    pub token: String,
    pub avatar_url: Option<String>,
    pub score: u32,
    pub score_softcore: u32,
}

/// Runs one of the shim's parsers, which share their status, body and error arguments.
fn parse(
    response: &Response,
    run: impl FnOnce(c_int, *const c_char, usize, *mut c_char, usize) -> c_int,
) -> Result<(), EngineError> {
    let (status, body, length) = response.parts();
    let mut error = [0 as c_char; 256];
    let code = run(status, body, length, error.as_mut_ptr(), error.len());
    if code == sys::UNL_OK {
        return Ok(());
    }
    let message = text(error.as_ptr());
    Err(match failure(code) {
        Failure::Auth => EngineError::AuthFailed(message),
        Failure::NotFound => EngineError::NotFound(message),
        Failure::Network | Failure::Server | Failure::WrongConsole => EngineError::Network(message),
    })
}

pub fn parse_login(response: &Response) -> Result<User, EngineError> {
    extern "C" fn on_user(ud: *mut c_void, u: *const sys::unl_user) {
        let (out, u) = unsafe { (&mut *ud.cast::<Option<User>>(), &*u) };
        *out = Some(User {
            username: text(u.username),
            display_name: text(u.display_name),
            token: text(u.token),
            avatar_url: optional(u.avatar_url),
            score: u.score,
            score_softcore: u.score_softcore,
        });
    }
    let mut user: Option<User> = None;
    parse(response, |status, body, len, err, err_size| unsafe {
        let ud = (&raw mut user).cast();
        sys::unl_parse_login(status, body, len, ud, on_user, err, err_size)
    })?;
    user.ok_or_else(|| EngineError::Network("empty login response".into()))
}

pub fn parse_resolve_hash(response: &Response) -> Result<Option<u32>, EngineError> {
    let mut id = 0;
    parse(response, |status, body, len, err, err_size| unsafe {
        sys::unl_parse_resolve_hash(status, body, len, &mut id, err, err_size)
    })?;
    Ok((id != 0).then_some(id))
}

pub fn parse_game_sets(response: &Response) -> Result<(RaGame, Vec<Achievement>), EngineError> {
    type Parsed = (Option<RaGame>, Vec<Achievement>);
    extern "C" fn on_game(ud: *mut c_void, g: *const sys::unl_game) {
        let (out, g) = unsafe { (&mut *ud.cast::<Parsed>(), &*g) };
        out.0 = Some(RaGame {
            game_id: g.id,
            title: text(g.title),
            icon_url: optional(g.icon_url),
        });
    }
    extern "C" fn on_achievement(ud: *mut c_void, a: *const sys::unl_achievement) {
        let out = unsafe { &mut *ud.cast::<Parsed>() };
        out.1.push(unsafe { achievement(&*a) });
    }
    let mut parsed: Parsed = (None, Vec::new());
    parse(response, |status, body, len, err, err_size| unsafe {
        let ud = (&raw mut parsed).cast();
        sys::unl_parse_game_sets(
            status,
            body,
            len,
            ud,
            on_game,
            on_achievement,
            err,
            err_size,
        )
    })?;
    match parsed {
        (Some(game), achievements) => Ok((game, achievements)),
        _ => Err(EngineError::NotFound("Unknown game".into())),
    }
}

pub fn parse_unlocks(response: &Response) -> Result<Vec<u32>, EngineError> {
    extern "C" fn on_id(ud: *mut c_void, id: u32) {
        unsafe { &mut *ud.cast::<Vec<u32>>() }.push(id);
    }
    let mut ids: Vec<u32> = Vec::new();
    parse(response, |status, body, len, err, err_size| unsafe {
        let ud = (&raw mut ids).cast();
        sys::unl_parse_unlocks(status, body, len, ud, on_id, err, err_size)
    })?;
    Ok(ids)
}

// ---- hashing ----

pub fn hash_file(console_id: u32, path: &Path) -> Result<String, EngineError> {
    let c_path = readable_file(path)?;
    let mut hash = [0 as c_char; 33];
    let mut error = [0 as c_char; 256];
    let ok = unsafe {
        sys::unl_hash_file(
            console_id,
            c_path.as_ptr(),
            hash.as_mut_ptr(),
            error.as_mut_ptr(),
            error.len(),
        )
    };
    if ok != 0 {
        return Ok(text(hash.as_ptr()));
    }
    Err(EngineError::Unsupported(
        optional(error.as_ptr()).unwrap_or_else(|| "this file cannot be identified".into()),
    ))
}

pub fn guess_console(path: &Path) -> Option<u32> {
    let c_path = readable_file(path).ok()?;
    Some(unsafe { sys::unl_guess_console(c_path.as_ptr()) }).filter(|id| *id != 0)
}

fn readable_file(path: &Path) -> Result<CString, EngineError> {
    use std::os::unix::ffi::OsStrExt;
    let meta = std::fs::metadata(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => EngineError::NotFound(path.display().to_string()),
        _ => EngineError::Io(e),
    })?;
    if !meta.is_file() {
        return Err(EngineError::Unsupported("not a file".into()));
    }
    std::fs::File::open(path)?;
    CString::new(path.as_os_str().as_bytes())
        .map_err(|_| EngineError::Unsupported("invalid path".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_client_is_casual() {
        assert!(!Client::new("http://127.0.0.1:1", Snapshot::default()).hardcore());
    }

    #[test]
    fn a_response_grows_and_stays_terminated() {
        let mut r = Response::with_capacity(200, 0);
        assert!(!r.is_json());
        for piece in [&b"{"[..], b"", &[b'x'; 5000], b"}"] {
            r.append(piece);
        }
        assert!(r.is_json());
        assert_eq!((r.parts().2, r.body.len()), (5002, 5003));
        assert_eq!(r.body[5001..], *b"}\0");
    }

    #[test]
    fn dropping_a_client_answers_what_it_asked() {
        let mut c = Client::new("http://127.0.0.1:1", Snapshot::default());
        c.login(&Credentials {
            username: "u".into(),
            token: "t".into(),
        });
        assert!(matches!(c.take()[..], [Output::Request(_)]));
        c.load("0123456789abcdef0123456789abcdef", 3);
        drop(c);
    }

    #[test]
    fn hashes_are_those_of_the_file_contents() {
        let dir = std::env::temp_dir().join(format!("unlockd-hash-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let rom = dir.join("game.gb");
        std::fs::write(&rom, b"abc").unwrap();
        assert_eq!(guess_console(&rom), Some(4));
        assert_eq!(
            hash_file(4, &rom).unwrap(),
            "900150983cd24fb0d6963f7d28e17f72"
        );
        for unclear in ["game.exe", "game.zip"] {
            std::fs::write(dir.join(unclear), b"abc").unwrap();
            assert_eq!(guess_console(&dir.join(unclear)), None, "{unclear}");
        }
        assert!(matches!(
            hash_file(4, &dir.join("absent.gb")),
            Err(EngineError::NotFound(_))
        ));
        assert!(matches!(
            hash_file(4, &dir),
            Err(EngineError::Unsupported(_))
        ));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
