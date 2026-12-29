//! A stand-in for RetroAchievements, so tests and demos never touch the real service.
//!
//! It speaks the part of the protocol rcheevos uses. State lives in memory only.

use std::collections::{BTreeMap, HashMap};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

pub const USERNAME: &str = "demo";
pub const PASSWORD: &str = "demo";
pub const TOKEN: &str = "mock-token";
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
    pub rarity: f32,
}

#[derive(Debug, Clone)]
pub struct MockGame {
    pub id: u32,
    pub console_id: u32,
    pub title: String,
    pub hashes: Vec<String>,
    pub achievements: Vec<MockAchievement>,
}

#[derive(Debug, Clone)]
pub struct MockRequest {
    /// The API call, e.g. `awardachievement`.
    pub call: String,
    pub params: HashMap<String, String>,
    pub user_agent: String,
}

struct State {
    games: Vec<MockGame>,
    /// Achievement id to unlock time, in seconds.
    unlocks: BTreeMap<u32, u64>,
    requests: Vec<MockRequest>,
    token: String,
    online: bool,
    delay: Duration,
    forgetful: bool,
    canned: HashMap<String, (u16, String)>,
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
            requests: Vec::new(),
            token: TOKEN.into(),
            online: true,
            delay: Duration::ZERO,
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

    /// Forget every unlock whenever a play session starts, so a demo can be repeated.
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

    pub fn unlock(&self, achievement_id: u32) {
        let mut state = self.state.lock().unwrap();
        state.unlocks.insert(achievement_id, now());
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

    let (status, content_type, answer) = if is_post {
        let params: HashMap<String, String> = String::from_utf8_lossy(&body)
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(k, v)| (percent_decode(k), percent_decode(v)))
            .collect();
        let call = params.get("r").cloned().unwrap_or_default();
        let mut s = state.lock().unwrap();
        s.requests.push(MockRequest {
            call: call.clone(),
            params: params.clone(),
            user_agent,
        });
        if let Some((status, body)) = s.canned.get(&call) {
            (*status, "text/html", body.clone())
        } else {
            let (status, value) = s.answer(&call, &params, &format!("http://{address}"));
            (status, "application/json", value.to_string())
        }
    } else {
        // Badges and avatars.
        let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'>\
                   <rect width='64' height='64' fill='#7a5cff'/>\
                   <circle cx='32' cy='32' r='16' fill='#ffd23f'/></svg>";
        (200, "image/svg+xml", svg.to_owned())
    };
    write!(
        &stream,
        "HTTP/1.1 {status} Mock\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{answer}",
        answer.len()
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
                        "Score": 0, "SoftcoreScore": self.score(), "Messages": 0,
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
                    self.unlocks.clear();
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
                    "Success": !again, "AchievementID": id, "Score": 0,
                    "SoftcoreScore": self.score(),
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

    fn score(&self) -> u32 {
        self.games
            .iter()
            .flat_map(|g| &g.achievements)
            .filter(|a| self.unlocks.contains_key(&a.id))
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
/// 720 frames.
/// Super Mario 64 (USA), with invented achievements that its title screen earns by itself: left
/// alone, it plays demos of the levels.
pub fn mario_game() -> MockGame {
    let achievement = |id, title: &str, description: &str, trigger: &str| MockAchievement {
        id,
        title: title.into(),
        description: description.into(),
        points: 5,
        trigger: trigger.into(),
        kind: None,
        rarity: 50.0,
    };
    MockGame {
        id: 9002,
        console_id: 2,
        title: "Super Mario 64".into(),
        hashes: vec!["20b854b239203baf6c961b850a4a51a2".into()],
        achievements: vec![
            // gGlobalTimer, 32 bits.
            achievement(201, "Ten Seconds In", "Let the game run", "0xX32d5d4>=300"),
            // gCurrLevelNum, 16 bits.
            achievement(
                202,
                "Somewhere Else",
                "Enter a level",
                "0x 32ddfa>1_d0x 32ddfa<=1",
            ),
            // gMarioStates[0].action is a single jump.
            achievement(
                203,
                "Wahoo",
                "Jump",
                "0xX33b17c=50333824_d0xX33b17c!=50333824",
            ),
        ],
    }
}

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
                "0xH0014=0_d0xH0014=1_0xH0010=1",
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
