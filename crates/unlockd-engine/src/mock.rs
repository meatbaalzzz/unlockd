//! A stand-in for RetroAchievements, so tests and demos never touch the real service.
//!
//! It speaks the part of the protocol rcheevos uses and the part of the web API Unlockd reads.
//! State lives in memory only.

mod collection;
mod web;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

pub use collection::{WEEKLY, collection};

pub const USERNAME: &str = "demo";
pub const PASSWORD: &str = "demo";
pub const TOKEN: &str = "mock-token";
pub const WEB_KEY: &str = "demo-key";
/// When the player joined, in seconds: 2024-02-10 09:30:00 UTC.
pub const MEMBER_SINCE: u64 = 1_707_557_400;
/// ROM hash the demo port reports, and the one [`demo_game`] answers to.
pub const DEMO_HASH: &str = "0123456789abcdef0123456789abcdef";

#[derive(Debug, Clone)]
pub struct MockAchievement {
    pub id: u32,
    pub title: String,
    pub description: String,
    pub points: u32,
    /// Trigger in RetroAchievements' own syntax.
    pub trigger: String,
    /// `progression`, `win_condition` or `missable`.
    pub kind: Option<String>,
    /// Percentage of the game's players who have it.
    pub rarity: f32,
}

#[derive(Debug, Clone)]
pub struct MockGame {
    pub id: u32,
    pub console_id: u32,
    pub title: String,
    pub hashes: Vec<String>,
    pub players: u32,
    pub achievements: Vec<MockAchievement>,
}

#[derive(Debug, Clone)]
pub struct MockRequest {
    /// The API call, e.g. `awardachievement`, or `GetUserProfile` in the web API.
    pub call: String,
    pub params: HashMap<String, String>,
    pub user_agent: String,
    pub at: Instant,
}

struct State {
    games: Vec<MockGame>,
    /// Achievement id to unlock time, in seconds.
    unlocks: BTreeMap<u32, u64>,
    /// The same for hardcore mode, which only the web API reports.
    hardcore: BTreeMap<u32, u64>,
    /// By what the web API numbers the subject (1 a game, 2 an achievement) and its id, oldest
    /// first.
    comments: HashMap<(u32, u32), Vec<Comment>>,
    requests: Vec<MockRequest>,
    token: String,
    online: bool,
    delay: Duration,
    delays: HashMap<String, Duration>,
    held: HashSet<String>,
    /// Web API requests still to be refused with 429, and the wait to ask for.
    throttle: (u32, u64),
    /// Web API requests being answered, now and at most.
    web_load: (u32, u32),
    forgetful: bool,
    canned: HashMap<String, (u16, String)>,
}

struct Comment {
    user: String,
    /// Seconds.
    at: u64,
    text: String,
}

pub struct MockServer {
    address: SocketAddr,
    state: Arc<Mutex<State>>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl MockServer {
    /// Listens on 127.0.0.1. Port 0 picks a free one.
    pub fn start(port: u16, games: Vec<MockGame>) -> io::Result<MockServer> {
        let listener = TcpListener::bind(("127.0.0.1", port))?;
        let address = listener.local_addr()?;
        let state = Arc::new(Mutex::new(State {
            games,
            unlocks: BTreeMap::new(),
            hardcore: BTreeMap::new(),
            comments: HashMap::new(),
            requests: Vec::new(),
            token: TOKEN.into(),
            online: true,
            delay: Duration::ZERO,
            delays: HashMap::new(),
            held: HashSet::new(),
            throttle: (0, 0),
            web_load: (0, 0),
            forgetful: false,
            canned: HashMap::new(),
        }));
        let stop = Arc::new(AtomicBool::new(false));
        let (shared, stopped) = (Arc::clone(&state), Arc::clone(&stop));
        let thread = std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                if stopped.load(Ordering::Relaxed) {
                    break;
                }
                let state = Arc::clone(&shared);
                std::thread::spawn(move || {
                    let _ = serve(stream, address, &state);
                });
            }
        });
        Ok(MockServer {
            address,
            state,
            stop,
            thread: Some(thread),
        })
    }

    pub fn url(&self) -> String {
        format!("http://{}", self.address)
    }

    /// While offline, connections are dropped without an answer.
    pub fn set_online(&self, online: bool) {
        self.state.lock().unwrap().online = online;
    }

    /// Time every answer takes.
    pub fn set_delay(&self, delay: Duration) {
        self.state.lock().unwrap().delay = delay;
    }

    /// Time answers of one kind take on top of that.
    pub fn set_call_delay(&self, call: &str, delay: Duration) {
        self.state.lock().unwrap().delays.insert(call.into(), delay);
    }

    /// Takes requests of one kind in, but neither acts on them nor answers until `release`.
    pub fn hold(&self, call: &str) {
        self.state.lock().unwrap().held.insert(call.into());
    }

    pub fn release(&self, call: &str) {
        self.state.lock().unwrap().held.remove(call);
    }

    /// Refuses the next `count` web API requests with 429, asking to wait some seconds.
    pub fn throttle(&self, count: u32, retry_after: u64) {
        self.state.lock().unwrap().throttle = (count, retry_after);
    }

    /// The most web API requests that were ever open at once.
    pub fn web_overlap(&self) -> u32 {
        self.state.lock().unwrap().web_load.1
    }

    /// Forget a game's unlocks whenever a play session of it starts, so a demo can be repeated.
    pub fn set_forgetful(&self, forgetful: bool) {
        self.state.lock().unwrap().forgetful = forgetful;
    }

    /// Changes the token, which makes the current one invalid.
    pub fn set_token(&self, token: &str) {
        self.state.lock().unwrap().token = token.into();
    }

    pub fn set_games(&self, games: Vec<MockGame>) {
        self.state.lock().unwrap().games = games;
    }

    /// Answers every request of one kind with this status and body, whatever it asks.
    pub fn set_answer(&self, call: &str, status: u16, body: &str) {
        let mut state = self.state.lock().unwrap();
        state.canned.insert(call.into(), (status, body.into()));
    }

    /// Back to its own answers.
    pub fn clear_answers(&self) {
        self.state.lock().unwrap().canned.clear();
    }

    pub fn unlock(&self, achievement_id: u32) {
        let mut state = self.state.lock().unwrap();
        state.unlocks.insert(achievement_id, now());
    }

    /// An unlock in the past, in seconds. A hardcore one counts as casual too, as in the web API.
    pub fn unlock_at(&self, achievement_id: u32, when: u64, hardcore: bool) {
        let mut state = self.state.lock().unwrap();
        let first = state.unlocks.entry(achievement_id).or_insert(when);
        *first = when.min(*first);
        if hardcore {
            state.hardcore.insert(achievement_id, when);
        }
    }

    /// A comment on an achievement.
    pub fn comment(&self, achievement_id: u32, user: &str, when: u64, text: &str) {
        self.comment_on((2, achievement_id), user, when, text);
    }

    pub fn game_comment(&self, game_id: u32, user: &str, when: u64, text: &str) {
        self.comment_on((1, game_id), user, when, text);
    }

    fn comment_on(&self, subject: (u32, u32), user: &str, when: u64, text: &str) {
        let mut state = self.state.lock().unwrap();
        let comments = state.comments.entry(subject).or_default();
        comments.push(Comment {
            user: user.into(),
            at: when,
            text: text.into(),
        });
    }

    pub fn unlocked(&self) -> Vec<u32> {
        self.state.lock().unwrap().unlocks.keys().copied().collect()
    }

    pub fn requests(&self) -> Vec<MockRequest> {
        self.state.lock().unwrap().requests.clone()
    }

    /// Requests of one kind, e.g. `awardachievement`.
    pub fn calls(&self, call: &str) -> Vec<MockRequest> {
        let mut requests = self.requests();
        requests.retain(|r| r.call == call);
        requests
    }

    /// Blocks until the server is dropped by another thread, i.e. forever in a binary.
    pub fn join(mut self) {
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for MockServer {
    fn drop(&mut self) {
        if let Some(thread) = self.thread.take() {
            self.stop.store(true, Ordering::Relaxed);
            let _ = TcpStream::connect(self.address);
            let _ = thread.join();
        }
    }
}

fn percent_decode(s: &str) -> String {
    let mut out = Vec::with_capacity(s.len());
    let mut bytes = s.bytes();
    while let Some(b) = bytes.next() {
        out.push(match b {
            b'+' => b' ',
            b'%' => {
                let digit = |b: Option<u8>| b.and_then(|b| (b as char).to_digit(16)).unwrap_or(0);
                let high = digit(bytes.next());
                (high * 16 + digit(bytes.next())) as u8
            }
            b => b,
        });
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn serve(stream: TcpStream, address: SocketAddr, state: &Mutex<State>) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(&stream);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let is_post = line.starts_with("POST");
    let url = line.split(' ').nth(1).unwrap_or_default().to_owned();
    let (mut length, mut user_agent) = (0, String::new());
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 || line == "\r\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            match name.to_ascii_lowercase().as_str() {
                "content-length" => length = value.trim().parse().unwrap_or(0),
                "user-agent" => user_agent = value.trim().to_owned(),
                _ => {}
            }
        }
    }
    let mut body = vec![0; usize::min(length, 1 << 20)];
    reader.read_exact(&mut body)?;

    let (online, delay) = {
        let s = state.lock().unwrap();
        (s.online, s.delay)
    };
    if !online {
        return Ok(());
    }
    std::thread::sleep(delay);

    let target = url.split('?').next().unwrap_or_default();
    let query = url.split_once('?').map_or("", |(_, q)| q);
    let web_call = target
        .strip_prefix("/API/API_")
        .and_then(|call| call.strip_suffix(".php"));
    let mut extra = String::new();
    let (status, content_type, answer) = if is_post || web_call.is_some() {
        let body = String::from_utf8_lossy(&body);
        let params: HashMap<String, String> = if is_post { &body } else { query }
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(k, v)| (percent_decode(k), percent_decode(v)))
            .collect();
        let call = match web_call {
            Some(call) => call.to_owned(),
            None => params.get("r").cloned().unwrap_or_default(),
        };
        let wait = {
            let mut s = state.lock().unwrap();
            s.requests.push(MockRequest {
                call: call.clone(),
                params: params.clone(),
                user_agent,
                at: Instant::now(),
            });
            if web_call.is_some() {
                s.web_load.0 += 1;
                s.web_load.1 = s.web_load.1.max(s.web_load.0);
            }
            s.delays.get(&call).copied().unwrap_or_default()
        };
        std::thread::sleep(wait);
        while state.lock().unwrap().held.contains(&call) {
            std::thread::sleep(Duration::from_millis(5));
        }
        let mut s = state.lock().unwrap();
        // Before the answer leaves: the client may ask again the moment it has it.
        s.web_load.0 -= u32::from(web_call.is_some());
        let base = format!("http://{address}");
        if web_call.is_some() && s.throttle.0 > 0 {
            s.throttle.0 -= 1;
            extra = format!("Retry-After: {}\r\n", s.throttle.1);
            let text = json!({"message": "Too Many Attempts."}).to_string();
            (429, "application/json", text)
        } else if let Some((status, body)) = s.canned.get(&call) {
            (*status, "text/html", body.clone())
        } else {
            let (status, value) = match web_call {
                Some(call) => s.web_answer(call, &params),
                None => s.answer(&call, &params, &base),
            };
            (status, "application/json", value.to_string())
        }
    } else {
        (200, "image/svg+xml", picture(target))
    };
    write!(
        &stream,
        "HTTP/1.1 {status} Mock\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\
         {extra}Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{answer}",
        answer.len()
    )
}

/// Badges, icons, boxes and avatars: a colour for each address, and grey for locked badges.
fn picture(path: &str) -> String {
    let hue = path.bytes().fold(7u32, |h, b| {
        h.wrapping_mul(31).wrapping_add(u32::from(b)) % 360
    });
    let vivid = if path.ends_with("_lock.png") { 0 } else { 55 };
    // Boxes lie down, like those of the Super Nintendo, and screens are a little wider than high.
    let (width, height) = match path.rsplit('/').next() {
        Some(name) if name.starts_with("box") => (88, 64),
        Some(name) if name.starts_with("play") => (73, 64),
        _ => (64, 64),
    };
    format!(
        "<svg xmlns='http://www.w3.org/2000/svg' width='{width}' height='{height}'>\
         <rect width='{width}' height='{height}' fill='hsl({hue},{vivid}%,42%)'/>\
         <path d='M24 16h16v8h8v16h-8v8H24v-8h-8V24h8z' fill='hsl({hue},{vivid}%,72%)'/></svg>"
    )
}

fn failure(status: u16, code: &str, message: &str) -> (u16, Value) {
    (
        status,
        json!({"Success": false, "Error": message, "Code": code, "Status": status}),
    )
}

impl State {
    fn answer(&mut self, call: &str, p: &HashMap<String, String>, base: &str) -> (u16, Value) {
        let get = |key: &str| p.get(key).map_or("", String::as_str);
        let game_id = get("g").parse::<u32>().unwrap_or(0);
        let hash = get("m");

        match call {
            "login2" => {
                let password = !get("p").is_empty() && get("p") == PASSWORD;
                let token = get("p").is_empty() && get("t") == self.token;
                if !get("u").eq_ignore_ascii_case(USERNAME) || !(password || token) {
                    return if get("p").is_empty() {
                        failure(401, "expired_token", "The access token has expired.")
                    } else {
                        failure(
                            401,
                            "invalid_credentials",
                            "Invalid user/password combination.",
                        )
                    };
                }
                return (
                    200,
                    json!({
                        "Success": true, "User": USERNAME, "Token": self.token,
                        "Score": self.score(true), "SoftcoreScore": self.score(false), "Messages": 0,
                        "Permissions": 1, "AccountType": "Registered",
                        "AvatarUrl": format!("{base}/UserPic/{USERNAME}.png"),
                    }),
                );
            }
            "gameid" => {
                let id = self.by_hash(hash).map_or(0, |g| g.id);
                return (200, json!({"Success": true, "GameID": id}));
            }
            _ => {}
        }

        if get("t") != self.token {
            return failure(401, "expired_token", "The access token has expired.");
        }
        match call {
            "achievementsets" => {
                let game = match game_id {
                    0 => self.by_hash(hash),
                    id => self.games.iter().find(|g| g.id == id),
                };
                match game {
                    Some(game) => (200, sets(game, base)),
                    None => failure(404, "not_found", "Unknown game."),
                }
            }
            "startsession" => {
                if self.forgetful {
                    let ids: Vec<_> = self.unlocks_of(game_id).map(|(id, _)| id).collect();
                    self.unlocks.retain(|id, _| !ids.contains(id));
                    self.hardcore.retain(|id, _| !ids.contains(id));
                }
                let unlocks: Vec<_> = self
                    .unlocks_of(game_id)
                    .map(|(id, when)| json!({"ID": id, "When": when}))
                    .collect();
                (
                    200,
                    json!({"Success": true, "HardcoreUnlocks": [], "Unlocks": unlocks, "ServerNow": now()}),
                )
            }
            "unlocks" => {
                let ids: Vec<_> = self.unlocks_of(game_id).map(|(id, _)| id).collect();
                (
                    200,
                    json!({"Success": true, "UserUnlocks": ids, "GameID": game_id, "HardcoreMode": false}),
                )
            }
            "ping" => (200, json!({"Success": true})),
            "awardachievement" => {
                let id = get("a").parse::<u32>().unwrap_or(0);
                let Some(game) = self.owner(id).map(|g| g.id) else {
                    return failure(404, "not_found", "Achievement not found.");
                };
                let late = get("o").parse::<u64>().unwrap_or(0);
                let again = self.unlocks.contains_key(&id);
                self.unlocks.entry(id).or_insert_with(|| now() - late);
                let total = self.owner(id).map_or(0, |g| g.achievements.len());
                let mut answer = json!({
                    "Success": !again, "AchievementID": id, "Score": self.score(true),
                    "SoftcoreScore": self.score(false),
                    "AchievementsRemaining": total - self.unlocks_of(game).count(),
                });
                if again {
                    answer["Error"] = json!("User already has this achievement awarded.");
                }
                (200, answer)
            }
            _ => failure(400, "bad_request", "Not implemented by the mock server."),
        }
    }

    fn by_hash(&self, hash: &str) -> Option<&MockGame> {
        self.games
            .iter()
            .find(|g| g.hashes.iter().any(|h| h.eq_ignore_ascii_case(hash)))
    }

    fn owner(&self, achievement_id: u32) -> Option<&MockGame> {
        self.games
            .iter()
            .find(|g| g.achievements.iter().any(|a| a.id == achievement_id))
    }

    fn unlocks_of(&self, game_id: u32) -> impl Iterator<Item = (u32, u64)> {
        self.unlocks
            .iter()
            .map(|(id, when)| (*id, *when))
            .filter(move |(id, _)| self.owner(*id).is_some_and(|g| g.id == game_id))
    }

    /// Points in one mode. Those of hardcore unlocks are not casual points too.
    fn score(&self, hardcore: bool) -> u32 {
        self.games
            .iter()
            .flat_map(|g| &g.achievements)
            .filter(|a| self.unlocks.contains_key(&a.id))
            .filter(|a| self.hardcore.contains_key(&a.id) == hardcore)
            .map(|a| a.points)
            .sum()
    }
}

fn sets(game: &MockGame, base: &str) -> Value {
    let achievements: Vec<_> = game
        .achievements
        .iter()
        .map(|a| {
            json!({
                "ID": a.id, "Title": a.title, "Description": a.description, "Points": a.points,
                "MemAddr": a.trigger, "Author": "Mock", "Flags": 3, "Type": a.kind,
                "BadgeName": a.id.to_string(), "Created": 1_700_000_000, "Modified": 1_700_000_000,
                "Rarity": a.rarity, "RarityHardcore": a.rarity / 2.0,
                "BadgeURL": format!("{base}/Badge/{}.png", a.id),
                "BadgeLockedURL": format!("{base}/Badge/{}_lock.png", a.id),
            })
        })
        .collect();
    json!({
        "Success": true, "GameId": game.id, "Title": game.title, "ConsoleId": game.console_id,
        "ImageIconUrl": format!("{base}/Images/{}.png", game.id),
        "RichPresenceGameId": game.id, "RichPresencePatch": "",
        "Sets": [{
            "AchievementSetId": game.id, "GameId": game.id, "Title": null, "Type": "core",
            "ImageIconUrl": format!("{base}/Images/{}.png", game.id),
            "Achievements": achievements, "Leaderboards": [],
        }],
    })
}

/// The made-up SNES game `port-sdk/demo` plays. Its script earns all five achievements in
/// 720 frames. The boss is a challenge: it is on from the first hit until the last.
pub fn demo_game() -> MockGame {
    let achievement =
        |id, title: &str, description: &str, points, trigger: &str, kind| MockAchievement {
            id,
            title: title.into(),
            description: description.into(),
            points,
            trigger: trigger.into(),
            kind: Option::<&str>::map(kind, str::to_owned),
            rarity: 90.0 - 17.5 * (id - 101) as f32,
        };
    MockGame {
        id: 9001,
        console_id: 3,
        title: "Demo Quest".into(),
        hashes: vec![DEMO_HASH.into()],
        players: 2000,
        achievements: vec![
            achievement(
                101,
                "Out the Door",
                "Reach the first level",
                5,
                "0xH0011=1_d0xH0011=0",
                Some("progression"),
            ),
            achievement(
                102,
                "Pocket Money",
                "Collect 10 coins",
                10,
                "0xH0012>=10_d0xH0012<10",
                None,
            ),
            achievement(
                103,
                "Written in Battery",
                "Save the game",
                3,
                "0xH20000=1_d0xH20000=0",
                Some("missable"),
            ),
            achievement(
                104,
                "Five Hits Later",
                "Defeat the boss",
                25,
                "0xH0010=1_0xH0014<5_T:0xH0014=0_T:d0xH0014=1",
                Some("progression"),
            ),
            achievement(
                105,
                "Roll Credits",
                "Finish the game",
                50,
                "0xH0010=2_d0xH0010=1",
                Some("win_condition"),
            ),
        ],
    }
}

/// Compiles `port-sdk/demo` with the system C compiler and returns the executable's path.
pub fn build_demo_port(out_dir: &Path) -> io::Result<PathBuf> {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../port-sdk/demo/demo_port.c");
    let binary = out_dir.join("demo_port");
    let status = std::process::Command::new("cc")
        .args([
            "-std=c99",
            "-O1",
            "-Wall",
            "-Wextra",
            "-Wpedantic",
            "-Werror",
            "-o",
        ])
        .arg(&binary)
        .arg(source)
        .status()?;
    if !status.success() {
        return Err(io::Error::other("the demo port does not compile"));
    }
    Ok(binary)
}
