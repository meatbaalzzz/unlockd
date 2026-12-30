//! One client for the daemon's socket. A thread keeps the connection, answers go back to
//! whoever asked by id, and everything else is an event.

use std::collections::HashMap;
use std::env;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, SyncSender, channel, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const QUICK: Duration = Duration::from_secs(10);
/// Whatever waits for RetroAchievements. The daemon gives up on the web API after a minute.
const SLOW: Duration = Duration::from_secs(90);

/// The daemon answers one request at a time per connection, so these get their own.
const SLOW_METHODS: &[&str] = &[
    "account.login",
    "account.logout",
    "account.set_web_key",
    "profile.get",
    "profile.games",
    "profile.unlocks",
    "ra.set",
    "achievement.detail",
    "achievement.recent",
    "achievement.comments",
    "ra.comments",
    "ra.masters",
    "achievement.week",
    "library.add",
    "library.link_rom",
    "game.achievements",
    "quiver.detect",
    "quiver.import",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApiError {
    pub code: String,
    pub message: String,
}

impl ApiError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
    /// Not one of the daemon's codes: there was no daemon to answer.
    fn down(e: impl std::fmt::Display) -> Self {
        Self::new("daemon_down", format!("no answer from the daemon: {e}"))
    }
}

pub type Reply = Result<Value, ApiError>;

#[derive(Debug)]
pub enum Notice {
    /// Connected and subscribed: from here on no event is missed.
    Up,
    /// The connection could not be made (`connected: false`) or ended.
    Down {
        connected: bool,
    },
    Event(Value),
}

struct Live {
    stream: UnixStream,
    pending: HashMap<u64, SyncSender<Reply>>,
    next: u64,
}

pub struct Client {
    socket: PathBuf,
    live: Mutex<Option<Live>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn socket_path() -> io::Result<PathBuf> {
    let absolute = |var| {
        env::var_os(var)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    };
    absolute("UNLOCKD_RUNTIME_DIR")
        .or_else(|| absolute("XDG_RUNTIME_DIR").map(|p| p.join("unlockd")))
        .map(|p| p.join("daemon.sock"))
        .ok_or_else(|| io::Error::other("neither UNLOCKD_RUNTIME_DIR nor XDG_RUNTIME_DIR is set"))
}

impl Client {
    pub fn new(socket: PathBuf) -> Self {
        Self {
            socket,
            live: Mutex::new(None),
        }
    }

    /// Connects, subscribes and reads until the connection ends.
    pub fn session(&self, notify: &impl Fn(Notice)) {
        let connected = self.converse(notify).is_ok();
        // Dropping the pending senders wakes everyone who was waiting for an answer.
        lock(&self.live).take();
        notify(Notice::Down { connected });
    }

    /// `Err` only if there was never a connection.
    fn converse(&self, notify: &impl Fn(Notice)) -> io::Result<()> {
        let stream = UnixStream::connect(&self.socket)?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        let mut lines = BufReader::new(stream.try_clone()?);
        // Id 0 is the subscription. Its answer proves that a daemon is listening.
        send(&stream, 0, "events.subscribe", &Value::Null)?;
        let mut line = String::new();
        let mut up = false;
        *lock(&self.live) = Some(Live {
            stream,
            pending: HashMap::new(),
            next: 1,
        });
        loop {
            line.clear();
            match lines.read_line(&mut line) {
                Ok(0) | Err(_) if up => return Ok(()),
                Ok(0) => return Err(io::ErrorKind::UnexpectedEof.into()),
                Err(e) => return Err(e),
                Ok(_) => {}
            }
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message.get("event").is_some() {
                notify(Notice::Event(message));
            } else if message["id"] == 0 {
                up = true;
                notify(Notice::Up);
            } else if let Some(id) = message["id"].as_u64() {
                let waiting = lock(&self.live)
                    .as_mut()
                    .and_then(|live| live.pending.remove(&id));
                if let Some(tx) = waiting {
                    // The caller may have given up.
                    let _ = tx.try_send(answer(message));
                }
            }
        }
    }

    /// Blocks until the daemon answers. Call it away from the main thread.
    pub fn call(&self, method: &str, params: &Value) -> Reply {
        if SLOW_METHODS.contains(&method) {
            return self.call_alone(method, params);
        }
        let (tx, rx) = sync_channel(1);
        let id = {
            let mut live = lock(&self.live);
            let live = live.as_mut().ok_or_else(|| ApiError::down("not running"))?;
            let id = live.next;
            live.next += 1;
            live.pending.insert(id, tx);
            if let Err(e) = send(&live.stream, id, method, params) {
                live.pending.remove(&id);
                // Half a line may be in the socket, so nothing else can use it.
                let _ = live.stream.shutdown(std::net::Shutdown::Both);
                return Err(ApiError::down(e));
            }
            id
        };
        rx.recv_timeout(QUICK).unwrap_or_else(|e| {
            if let Some(live) = lock(&self.live).as_mut() {
                live.pending.remove(&id);
            }
            Err(ApiError::down(e))
        })
    }

    fn call_alone(&self, method: &str, params: &Value) -> Reply {
        let ask = || -> io::Result<Value> {
            let stream = UnixStream::connect(&self.socket)?;
            stream.set_read_timeout(Some(SLOW))?;
            send(&stream, 1, method, params)?;
            let mut line = String::new();
            if BufReader::new(stream).read_line(&mut line)? == 0 {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            Ok(serde_json::from_str(&line)?)
        };
        answer(ask().map_err(ApiError::down)?)
    }
}

fn send(mut stream: &UnixStream, id: u64, method: &str, params: &Value) -> io::Result<()> {
    let params = if params.is_null() { &json!({}) } else { params };
    let line = format!(
        "{}\n",
        json!({"id": id, "method": method, "params": params})
    );
    stream.write_all(line.as_bytes())
}

fn answer(mut message: Value) -> Reply {
    match message.get_mut("error") {
        None => Ok(message["result"].take()),
        Some(e) => Err(serde_json::from_value(e.take())
            .unwrap_or_else(|_| ApiError::new("io", "the daemon sent an answer without sense"))),
    }
}

/// Keeps one client connected for as long as the program runs.
pub struct Link {
    pub client: Arc<Client>,
    kick: Sender<()>,
    kicked: Mutex<Option<Receiver<()>>>,
}

impl Link {
    pub fn new(socket: PathBuf) -> Self {
        let (kick, kicked) = channel();
        Self {
            client: Arc::new(Client::new(socket)),
            kick,
            kicked: Mutex::new(Some(kicked)),
        }
    }

    /// Tries again at once instead of waiting.
    pub fn kick(&self) {
        let _ = self.kick.send(());
    }

    /// Starts the thread that connects and reconnects. Later calls do nothing and say so.
    pub fn run(&self, notify: impl Fn(Notice) + Send + 'static) -> bool {
        let Some(kicked) = lock(&self.kicked).take() else {
            return false;
        };
        let client = self.client.clone();
        std::thread::spawn(move || {
            let mut pause = Duration::from_millis(250);
            loop {
                let up = std::cell::Cell::new(false);
                client.session(&|n| {
                    up.set(up.get() || matches!(n, Notice::Up));
                    notify(n);
                });
                pause = if up.get() {
                    Duration::from_millis(250)
                } else {
                    (pause * 2).min(Duration::from_secs(4))
                };
                match kicked.recv_timeout(pause) {
                    Ok(()) => pause = Duration::from_millis(100),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
        });
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::thread;

    fn socket(name: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("unlockd-desktop-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        let _ = std::fs::remove_file(&path);
        path
    }

    /// Answers every request with its own method name, and pushes an event before each.
    fn serve(listener: &UnixListener, requests: usize) {
        let (stream, _) = listener.accept().unwrap();
        let mut lines = BufReader::new(stream.try_clone().unwrap());
        let mut line = String::new();
        for _ in 0..requests {
            line.clear();
            if lines.read_line(&mut line).unwrap() == 0 {
                return;
            }
            let ask: Value = serde_json::from_str(&line).unwrap();
            let reply = if ask["method"] == "bad" {
                json!({"id": ask["id"], "error": {"code": "not_found", "message": "no"}})
            } else {
                json!({"id": ask["id"], "result": ask["method"]})
            };
            let event = json!({"event": "tick", "data": 1});
            (&stream)
                .write_all(format!("{event}\nnot json\n{reply}\n").as_bytes())
                .unwrap();
        }
    }

    #[test]
    fn answers_errors_events_and_reconnection() {
        let path = socket("a");
        let listener = UnixListener::bind(&path).unwrap();
        let server = thread::spawn(move || {
            serve(&listener, 3);
            serve(&listener, 1);
        });
        let link = Link::new(path);
        let (tx, rx) = channel();
        assert!(link.run(move |n| drop(tx.send(n))));
        assert!(!link.run(|_| {}), "one thread is enough");
        let next = || rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(matches!(next(), Notice::Event(_)));
        assert!(matches!(next(), Notice::Up));
        assert_eq!(
            link.client.call("daemon.status", &Value::Null),
            Ok(json!("daemon.status"))
        );
        assert_eq!(
            link.client.call("bad", &Value::Null).unwrap_err().code,
            "not_found"
        );
        // The first connection has served its three requests and closes.
        while !matches!(next(), Notice::Down { connected: true }) {}
        while !matches!(next(), Notice::Up) {}
        server.join().unwrap();
    }

    #[test]
    fn a_missing_daemon_is_an_error_and_not_a_hang() {
        let client = Client::new(socket("b"));
        for method in ["daemon.status", "account.login"] {
            assert_eq!(
                client.call(method, &Value::Null).unwrap_err().code,
                "daemon_down"
            );
        }
        let seen = std::cell::Cell::new(false);
        client.session(&|n| seen.set(matches!(n, Notice::Down { connected: false })));
        assert!(seen.get());
    }

    #[test]
    fn a_slow_answer_does_not_hold_the_others() {
        let path = socket("c");
        let listener = UnixListener::bind(&path).unwrap();
        thread::spawn(move || {
            let listener = &listener;
            thread::scope(|s| {
                let (first, _) = listener.accept().unwrap();
                s.spawn(move || {
                    let (second, _) = listener.accept().unwrap();
                    let mut line = String::new();
                    BufReader::new(&second).read_line(&mut line).unwrap();
                    thread::sleep(Duration::from_millis(400));
                    (&second)
                        .write_all(b"{\"id\":1,\"result\":\"late\"}\n")
                        .unwrap();
                });
                let mut lines = BufReader::new(first.try_clone().unwrap());
                let mut line = String::new();
                while lines.read_line(&mut line).unwrap() > 0 {
                    let ask: Value = serde_json::from_str(&line).unwrap();
                    writeln!(&first, "{}", json!({"id": ask["id"], "result": "quick"})).unwrap();
                    line.clear();
                }
            });
        });
        let link = Link::new(path);
        let (tx, rx) = channel();
        link.run(move |n| {
            if matches!(n, Notice::Up) {
                let _ = tx.send(());
            }
        });
        rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let client = link.client.clone();
        let slow = thread::spawn(move || client.call("game.achievements", &Value::Null));
        thread::sleep(Duration::from_millis(50));
        assert_eq!(
            link.client.call("settings.get", &Value::Null),
            Ok(json!("quick"))
        );
        assert!(!slow.is_finished());
        assert_eq!(slow.join().unwrap(), Ok(json!("late")));
    }
}
