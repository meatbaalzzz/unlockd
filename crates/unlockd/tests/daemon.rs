//! Runs the real daemon and command line client in temporary folders, against the mock
//! RetroAchievements server and the demo port. `systemctl`, `notify-send` and the overlay
//! are fakes, so nothing on the developer's desktop changes.

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::{PermissionsExt, symlink};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use unlockd_engine::mock::{self, MockServer};

const DAEMON: &str = env!("CARGO_BIN_EXE_unlockd");
const CTL: &str = env!("CARGO_BIN_EXE_unlockctl");
const PATIENCE: Duration = Duration::from_secs(10);

struct World {
    dir: PathBuf,
    server: MockServer,
    daemon: Option<Child>,
    /// Extra environment for the daemon.
    env: Vec<(&'static str, PathBuf)>,
}

impl World {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("unlockd-it-{}-{name}", std::process::id()));
        let w = Self {
            dir,
            server: MockServer::start(0, vec![mock::demo_game()]).unwrap(),
            daemon: None,
            env: Vec::new(),
        };
        for sub in ["bin", "home", "roms"] {
            fs::create_dir_all(w.path(sub)).unwrap();
        }
        w.script("bin/notify-send", "echo \"$@\" >> \"$HOME/notifications\"");
        w.script(
            "bin/systemctl",
            "echo \"$@\" >> \"$HOME/systemctl\"\n\
             case \"$2\" in\n\
             is-enabled) cat \"$HOME/enabled\" 2>/dev/null || { echo disabled; exit 1; };;\n\
             enable) echo enabled > \"$HOME/enabled\";;\n\
             disable) rm -f \"$HOME/enabled\";;\n\
             esac",
        );
        w
    }

    fn path(&self, p: &str) -> PathBuf {
        self.dir.join(p)
    }

    fn script(&self, path: &str, body: &str) -> PathBuf {
        let p = self.path(path);
        let text = p.with_extension("text");
        fs::write(&text, format!("#!/bin/sh\n{body}\n")).unwrap();
        // Copied by another process: if this one had the program open for writing, a test
        // forking at that moment would make it "text file busy".
        let copied = Command::new("install")
            .args(["-m", "755"])
            .args([&text, &p])
            .status();
        assert!(copied.unwrap().success());
        p
    }

    fn command(&self, program: &str) -> Command {
        let mut c = Command::new(program);
        let path = format!("{}:/usr/bin:/bin", self.path("bin").display());
        c.env_clear()
            .env("PATH", path)
            .env("HOME", self.path("home"))
            .env("LANG", "C")
            .env("WAYLAND_DISPLAY", "none")
            .env("XDG_CONFIG_HOME", self.path("home/config"))
            .env("XDG_DATA_HOME", self.path("home/share"))
            .env("UNLOCKD_RUNTIME_DIR", self.path("run"))
            .env("UNLOCKD_CONFIG_DIR", self.path("config"))
            .env("UNLOCKD_DATA_DIR", self.path("data"))
            .env("UNLOCKD_RA_HOST", self.server.url());
        c
    }

    fn start(&mut self) {
        assert!(self.daemon.is_none());
        let log = fs::File::options()
            .create(true)
            .append(true)
            .open(self.path("log"))
            .unwrap();
        self.daemon = Some(
            self.command(DAEMON)
                .envs(self.env.clone())
                .stderr(log)
                .spawn()
                .unwrap(),
        );
        wait_for("the socket", || {
            UnixStream::connect(self.path("run/daemon.sock")).is_ok()
        });
    }

    /// Asks the daemon to stop as systemd does, and checks that it leaves cleanly.
    fn stop(&mut self) {
        let mut child = self.daemon.take().unwrap();
        let pid = rustix::process::Pid::from_child(&child);
        rustix::process::kill_process(pid, rustix::process::Signal::TERM).unwrap();
        wait_for("the daemon to stop", || child.try_wait().unwrap().is_some());
        assert!(child.wait().unwrap().success());
        assert!(!self.path("run/daemon.sock").exists());
    }

    fn client(&self) -> Client {
        let s = UnixStream::connect(self.path("run/daemon.sock")).unwrap();
        s.set_read_timeout(Some(PATIENCE)).unwrap();
        Client {
            stream: BufReader::new(s),
            events: Vec::new(),
        }
    }

    fn ctl(&self, args: &[&str], stdin: &str) -> Output {
        let mut child = self
            .command(CTL)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        // The client may exit without reading.
        let _ = child.stdin.take().unwrap().write_all(stdin.as_bytes());
        child.wait_with_output().unwrap()
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.path(path)).unwrap_or_default()
    }

    fn json(&self, path: &str) -> Value {
        serde_json::from_str(&self.read(path)).unwrap()
    }

    /// A made-up SNES ROM the mock server knows as Demo Quest. Returns its path and hash.
    fn known_rom(&self) -> (PathBuf, String) {
        let rom = self.path("roms/demo.sfc");
        fs::write(&rom, vec![0x5a; 0x8000]).unwrap();
        let hash = unlockd_engine::hash_rom(3, &rom).unwrap();
        let mut game = mock::demo_game();
        game.hashes.push(hash.clone());
        self.server.set_games(vec![game]);
        (rom, hash)
    }

    /// Twelve games, and a player who has been at them for months.
    fn collection(&self) {
        self.server.set_games(mock::collection());
        self.server.fill();
    }

    /// A native game: a script in its own folder that runs the demo port.
    fn demo_game(&self, args: &str) -> PathBuf {
        fs::create_dir_all(self.path("game")).unwrap();
        let program = demo_port();
        self.script(
            "game/play.sh",
            &format!("pwd > cwd\nexec '{}' {args}", program.display()),
        )
    }
}

impl Drop for World {
    fn drop(&mut self) {
        if let Some(mut c) = self.daemon.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        if std::thread::panicking() {
            eprintln!("daemon log:\n{}", self.read("log"));
        }
        // A fake that is still exiting may add a file while the folder is being removed.
        for _ in 0..50 {
            if fs::remove_dir_all(&self.dir).is_ok() || !self.dir.exists() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

fn demo_port() -> &'static Path {
    static PORT: OnceLock<PathBuf> = OnceLock::new();
    PORT.get_or_init(|| {
        let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("demo-port");
        fs::create_dir_all(&dir).unwrap();
        mock::build_demo_port(&dir).unwrap()
    })
}

fn wait_for(what: &str, done: impl FnMut() -> bool) {
    wait_up_to(PATIENCE, what, done);
}

fn wait_up_to(limit: Duration, what: &str, mut done: impl FnMut() -> bool) {
    let limit = Instant::now() + limit;
    while !done() {
        assert!(Instant::now() < limit, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

struct Client {
    stream: BufReader<UnixStream>,
    events: Vec<Value>,
}

impl Client {
    fn read(&mut self) -> Value {
        let mut line = String::new();
        self.stream.read_line(&mut line).unwrap();
        assert!(!line.is_empty(), "the daemon hung up");
        serde_json::from_str(&line).unwrap()
    }

    fn request(&mut self, method: &str, params: Value) -> Value {
        let line = json!({"id": 1, "method": method, "params": params});
        self.stream
            .get_mut()
            .write_all(format!("{line}\n").as_bytes())
            .unwrap();
        loop {
            let v = self.read();
            if v.get("event").is_none() {
                return v;
            }
            self.events.push(v);
        }
    }

    fn ok(&mut self, method: &str, params: Value) -> Value {
        let v = self.request(method, params);
        assert!(v.get("error").is_none(), "{method}: {v}");
        v["result"].clone()
    }

    fn error(&mut self, method: &str, params: Value) -> String {
        let v = self.request(method, params);
        v["error"]["code"]
            .as_str()
            .unwrap_or_else(|| panic!("{method} succeeded: {v}"))
            .into()
    }

    fn login(&mut self) {
        let p = json!({"username": mock::USERNAME, "password": mock::PASSWORD});
        self.ok("account.login", p);
    }

    fn web_key(&mut self) -> Value {
        self.login();
        self.ok("account.set_web_key", json!({"key": mock::WEB_KEY}))
    }

    /// The data of the next event of this name that satisfies `wanted`.
    fn event(&mut self, name: &str, wanted: impl Fn(&Value) -> bool) -> Value {
        let limit = Instant::now() + PATIENCE;
        let mut seen = 0;
        loop {
            while seen < self.events.len() {
                if self.events[seen]["event"] == name && wanted(&self.events[seen]["data"]) {
                    return self.events.remove(seen)["data"].take();
                }
                seen += 1;
            }
            assert!(Instant::now() < limit, "no {name} event");
            let v = self.read();
            self.events.push(v);
        }
    }
}

#[test]
fn the_account_is_kept_without_the_password() {
    let mut w = World::new("account");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    assert_eq!(c.ok("daemon.status", json!({}))["account"], Value::Null);
    let wrong = json!({"username": "demo", "password": "wrong-pass-123"});
    assert_eq!(c.error("account.login", wrong), "auth_failed");
    assert_eq!(
        c.error("account.login", json!({"username": "demo"})),
        "bad_request"
    );
    assert!(!w.path("data/credentials.json").exists());

    c.login();
    assert_eq!(c.event("account.changed", |_| true)["username"], "demo");
    let file = w.path("data/credentials.json");
    assert_eq!(
        fs::metadata(&file).unwrap().permissions().mode() & 0o777,
        0o600
    );
    let saved = w.json("data/credentials.json");
    assert_eq!(saved["token"], mock::TOKEN);
    assert!(saved.get("password").is_none());
    let agent = &w.server.calls("login2")[0].user_agent;
    assert!(
        agent.starts_with(&format!("Unlockd/{}", env!("CARGO_PKG_VERSION"))),
        "{agent}"
    );

    // Offline after a restart, the account is still shown.
    w.stop();
    w.server.set_online(false);
    w.start();
    let status = w.client().ok("daemon.status", json!({}));
    assert_eq!(status["account"]["username"], "demo");
    w.stop();

    let data = w.path("data");
    let leave_copies = || {
        for old in ["credentials.json.bak", ".credentials.json.4242.tmp"] {
            fs::copy(&file, data.join(old)).unwrap();
        }
    };
    let files = || fs::read_dir(&data).unwrap().count();

    // A token the server no longer accepts is forgotten.
    leave_copies();
    w.server.set_online(true);
    w.server.set_token("another-token");
    w.start();
    wait_for("the login to be dropped", || files() == 0);
    let mut c = w.client();
    assert_eq!(c.ok("daemon.status", json!({}))["account"], Value::Null);
    w.server.set_token(mock::TOKEN);
    c.login();
    leave_copies();
    c.ok("account.logout", json!({}));
    assert_eq!(files(), 0);
    w.stop();
    let log = w.read("log");
    for secret in [
        "wrong-pass-123",
        mock::TOKEN,
        "another-token",
        mock::USERNAME,
    ] {
        assert!(!log.contains(secret), "{secret} is in the log");
    }
}

#[test]
fn a_game_is_played_from_launch_to_mastery() {
    let mut w = World::new("play");
    // Records what a subscribed overlay receives.
    let overlay = w.script(
        "overlay",
        &format!("echo start >> \"$HOME/overlay\"\nexec '{CTL}' --json watch >> \"$HOME/overlay\""),
    );
    symlink(&overlay, w.path("bin/unlockd-overlay")).unwrap();
    let (rom, hash) = w.known_rom();
    let exe = w.demo_game(&format!(
        "--hash {hash} --wait 5 --fps 90 --frames 730 --hold 20"
    ));
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.login();
    let game = c.ok(
        "library.add",
        json!({"name": "My Quest", "rom": rom, "executable": exe, "kind": "recomp"}),
    );
    assert_eq!(game["console"]["id"], 3, "guessed from the ROM");
    assert_eq!(game["rom"]["status"], "matched");
    assert_eq!(game["support"], "waiting");
    let id = game["id"].clone();

    c.ok("library.launch", json!({"id": id}));
    let s = c.event("session.started", |_| true);
    let started = Instant::now();
    assert_eq!(s["game"]["id"], id);
    assert_eq!(s["game"]["support"], "live");
    assert_eq!(s["port_name"], "Demo Port");
    let u = c.event("achievement.unlocked", |_| true);
    assert_eq!(u["achievement"]["title"], "Out the Door");
    assert_eq!(u["game"]["id"], id);
    let toast = c.event("overlay.toast", |t| t["kind"] == "connected");
    assert_eq!(toast["title"], "Demo Quest");
    assert_eq!(toast["description"], "0 of 5 achievements unlocked");
    let on = c.event("overlay.challenges", |l| l[0]["title"] == "Five Hits Later");
    assert_eq!(on.as_array().unwrap().len(), 1);
    assert_eq!(on[0]["description"], "Defeat the boss");
    c.event("overlay.toast", |t| t["title"] == "Five Hits Later");
    c.event("overlay.toast", |t| t["title"] == "Roll Credits");
    c.event("overlay.toast", |t| t["kind"] == "mastery");
    let s = c.event("session.updated", |s| s["unlocked"] == 5);
    assert_eq!((&s["state"], &s["total"]), (&json!("active"), &json!(5)));
    wait_for("the awards", || w.server.unlocked().len() == 5);
    for award in w.server.calls("awardachievement") {
        assert_eq!(award.params["h"], "0", "casual only");
    }

    let challenges: Vec<&Value> = c
        .events
        .iter()
        .filter(|e| e["event"] == "overlay.challenges")
        .collect();
    assert_eq!(challenges.last().unwrap()["data"], json!([]), "it is over");

    let updates: Vec<&Value> = c
        .events
        .iter()
        .filter(|e| e["event"] == "session.updated")
        .collect();
    let allowed = started.elapsed().as_secs() as usize + 1;
    assert!(updates.len() <= allowed, "{} updates", updates.len());
    assert!(!c.events.iter().any(|e| e.to_string().contains("0xH")));

    // The overlay subscribed late, so it can only have the first toast if it was held.
    wait_for("the overlay", || w.read("home/overlay").contains("mastery"));
    let seen = w.read("home/overlay");
    assert_eq!(seen.matches("start\n").count(), 1);
    assert_eq!(seen.matches(r#""kind":"connected""#).count(), 1, "{seen}");
    assert_eq!(w.read("home/notifications"), "");
    let cwd = w.read("game/cwd");
    assert_eq!(cwd.trim(), w.path("game").to_str().unwrap());

    let set = c.ok("game.achievements", json!({"id": id}));
    assert_eq!(
        (&set["unlocked"], &set["earned_points"]),
        (&json!(5), &json!(93))
    );
    assert!(!set.to_string().contains("0xH"));
    assert_eq!(
        c.ok("daemon.status", json!({}))["account"]["softcore_points"],
        93
    );

    // The game outlives the daemon, and connects again to the next one.
    w.stop();
    let running = || {
        fs::read_dir(w.path("run/ports"))
            .unwrap()
            .any(|e| e.unwrap().path().extension().is_some_and(|x| x == "umc"))
    };
    assert!(running());
    let stored = &w.json("data/library.json")["games"][0];
    assert_eq!(stored["port_id"], "demo-port");
    assert!(stored["last_played"].as_i64().unwrap() > 1_700_000_000_000);
    assert!(stored["play_time"].as_u64().unwrap() >= 1);
    assert_eq!(stored["ra"]["title"], "Demo Quest");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    wait_for("the session to come back", || {
        c.ok("daemon.status", json!({}))["sessions"][0]["game"]["id"] == id
    });
    let pid: i32 = {
        let name = fs::read_dir(w.path("run/ports"))
            .unwrap()
            .find_map(|e| e.unwrap().file_name().into_string().ok())
            .unwrap();
        name.split('-').next().unwrap().parse().unwrap()
    };
    let pid = rustix::process::Pid::from_raw(pid).unwrap();
    rustix::process::kill_process(pid, rustix::process::Signal::TERM).unwrap();
    c.event("session.ended", |_| true);
    let games = c.ok("library.list", json!({}));
    assert_eq!(games.as_array().unwrap().len(), 1);
    assert_eq!(games[0]["support"], "ready");
    w.stop();

    let mut everything = w.read("log");
    for f in ["data/library.json", "home/overlay"] {
        everything += &w.read(f);
    }
    assert!(!everything.contains("0xH"), "achievement logic leaked");
    assert!(!w.read("log").contains(mock::USERNAME));
}

#[test]
fn an_unknown_port_joins_the_library_and_notifications_replace_the_overlay() {
    let mut w = World::new("unknown");
    w.script("overlay", "echo start >> \"$HOME/overlay\"; exit 3");
    symlink(w.path("overlay"), w.path("bin/unlockd-overlay")).unwrap();
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.login();
    let mut port = w
        .command(demo_port().to_str().unwrap())
        .args(["--wait", "5", "--fps", "240", "--frames", "300"])
        .args(["--id", "found-port", "--name", "Found <b>Port</b>"])
        .spawn()
        .unwrap();
    let s = c.event("session.started", |_| true);
    assert_eq!(s["game"]["name"], "Found <b>Port</b>");
    assert_eq!(s["game"]["port_id"], "found-port");
    c.event("session.ended", |_| true);
    port.wait().unwrap();
    wait_for("a notification", || {
        w.read("home/notifications").contains("Out the Door")
    });
    assert_eq!(w.read("home/overlay"), "start\n");
    // This port unlocks something within a second, and "connected" still comes first.
    let toasts: Vec<_> = c
        .events
        .iter()
        .filter(|e| e["event"] == "overlay.toast")
        .map(|e| &e["data"]["kind"])
        .collect();
    assert_eq!(toasts, ["connected", "achievement"]);
    let games = c.ok("library.list", json!({}));
    assert_eq!(games[0]["ra"]["title"], "Demo Quest");
    assert_eq!(games[0]["support"], "ready");

    c.ok("library.remove", json!({"id": games[0]["id"]}));
    assert_eq!(c.ok("library.list", json!({})), json!([]));
    assert_eq!(c.error("library.remove", json!({"id": "x"})), "not_found");
}

#[test]
fn library_requests_are_checked() {
    let mut w = World::new("library");
    let (rom, hash) = w.known_rom();
    w.start();
    let mut c = w.client();
    let add = |p: Value| ("library.add", p);
    for ((method, p), code) in [
        (add(json!({})), "bad_request"),
        (add(json!({"name": "  "})), "bad_request"),
        (
            add(json!({"name": "x", "rom": "relative.sfc"})),
            "bad_request",
        ),
        (
            add(json!({"name": "x", "rom": "/no/such.sfc"})),
            "not_found",
        ),
        (add(json!({"name": "x", "console_id": 9999})), "bad_request"),
        (add(json!({"name": "x", "kind": "emulator"})), "bad_request"),
        (("library.launch", json!({"id": "none"})), "not_found"),
        (("game.achievements", json!({"id": "none"})), "not_found"),
        (("no.such", json!({})), "bad_request"),
        (
            ("settings.set", json!({"overlay": {"theme": "none"}})),
            "bad_request",
        ),
        (("settings.set", json!([1])), "bad_request"),
    ] {
        assert_eq!(c.error(method, p.clone()), code, "{method} {p}");
    }

    let windows = w.path("game.exe");
    fs::write(&windows, "MZ").unwrap();
    let g = c.ok("library.add", json!({"name": "Win", "executable": windows}));
    assert_eq!(g["runner"], "proton");
    assert_eq!(
        c.error("library.launch", json!({"id": g["id"]})),
        "unsupported"
    );
    assert_eq!(
        c.error("game.achievements", json!({"id": g["id"]})),
        "not_logged_in"
    );
    c.login();
    assert_eq!(
        c.error("game.achievements", json!({"id": g["id"]})),
        "not_found"
    );

    let g = c.ok("library.link_rom", json!({"id": g["id"], "path": rom}));
    assert_eq!(
        (&g["rom"]["hash"], &g["ra"]["game_id"]),
        (&json!(hash), &json!(9001))
    );
    let set = c.ok("game.achievements", json!({"id": g["id"]}));
    assert_eq!(set["achievements"].as_array().unwrap().len(), 5);
    assert_eq!(
        c.ok("library.list", json!({}))[0]["ra"]["title"],
        "Demo Quest"
    );

    let other = w.path("roms/other.sfc");
    fs::write(&other, vec![1; 0x8000]).unwrap();
    let g = c.ok("library.link_rom", json!({"id": g["id"], "path": other}));
    assert_eq!(
        (&g["rom"]["status"], &g["ra"]),
        (&json!("unmatched"), &Value::Null)
    );
    fs::remove_file(&other).unwrap();
    assert_eq!(
        c.ok("library.list", json!({}))[0]["rom"]["status"],
        "missing"
    );
    assert!(rom.exists());
}

#[test]
fn roms_linked_offline_are_checked_later() {
    let mut w = World::new("offline");
    let (rom, _) = w.known_rom();
    w.server.set_online(false);
    w.start();
    let mut c = w.client();
    let g = c.ok("library.add", json!({"name": "Quest", "rom": rom}));
    assert_eq!(g["rom"]["status"], "unverified");
    let p = json!({"username": "demo", "password": "demo"});
    assert_eq!(c.error("account.login", p), "network");
    w.server.set_online(true);
    c.login();
    wait_for("the ROM check", || {
        c.ok("library.list", json!({}))[0]["rom"]["status"] == "matched"
    });
}

#[test]
fn a_slow_server_blocks_neither_other_clients_nor_shutdown() {
    let mut w = World::new("slow");
    w.start();
    w.server.set_delay(Duration::from_secs(5));
    let mut waiting = w.client();
    let login = json!({"id": 1, "method": "account.login", "params": {"username": "demo", "password": "demo"}});
    waiting
        .stream
        .get_mut()
        .write_all(format!("{login}\n").as_bytes())
        .unwrap();
    std::thread::sleep(Duration::from_millis(200));
    let asked = Instant::now();
    let mut c = w.client();
    c.ok("daemon.status", json!({}));
    c.ok("settings.set", json!({"onboarded": true}));
    assert!(asked.elapsed() < Duration::from_secs(1));
    let asked = Instant::now();
    w.stop();
    assert!(asked.elapsed() < Duration::from_secs(8));
}

#[test]
fn undelivered_unlocks_are_reported() {
    let mut w = World::new("undelivered");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.login();
    let mut port = w
        .command(demo_port().to_str().unwrap())
        .args(["--wait", "5", "--fps", "60", "--frames", "0"])
        .spawn()
        .unwrap();
    c.event("session.updated", |s| s["state"] == "active");
    w.server.set_online(false);
    c.event("achievement.unlocked", |_| true);
    let warnings = |w: &World| {
        let status = w.client().ok("daemon.status", json!({}));
        status["warnings"].to_string()
    };
    let text = "1 achievement has not reached RetroAchievements yet";
    wait_for("the warning", || warnings(&w).contains(text));
    port.kill().unwrap();
    port.wait().unwrap();
    // Still remembered after the game.
    c.event("session.ended", |_| true);
    assert!(warnings(&w).contains(text));
    w.stop();
    let line = "unlocks lost because they could not be delivered: 1";
    assert!(w.read("log").contains(line), "{}", w.read("log"));

    w.server.set_online(true);
    w.start();
    assert_eq!(warnings(&w), "[]");
    assert!(w.server.unlocked().is_empty(), "never kept on disk");
}

#[test]
fn quiver_games_are_imported_and_followed() {
    let mut w = World::new("quiver");
    let (rom, _) = w.known_rom();
    let quiver = w.path("home/share/com.quiverlauncher.app");
    fs::create_dir_all(quiver.join("Games/One")).unwrap();
    let write = |name: &str, v: Value| {
        // Quiver replaces files by renaming.
        let tmp = quiver.join(format!("{name}.tmp"));
        fs::write(&tmp, v.to_string()).unwrap();
        fs::rename(tmp, quiver.join(name)).unwrap();
    };
    let info = |name: &str| json!({"name": name, "projectName": format!("{name} Recomp"), "tags": ["recomp"], "consoles": ["snes"]});
    write("apps-folder.json", json!({"path": quiver.join("Games")}));
    write(
        "library.json",
        json!([{"id": "one"}, {"id": "two"}, {"id": "three"}]),
    );
    write(
        "catalog.json",
        json!({"one": info("One"), "two": info("Two"), "three": info("Three")}),
    );
    let one = json!({"folder": "One", "playTime": 60, "copies": {"rom": {"placed": rom}}});
    write(
        "installs.json",
        json!({"one": one, "two": {"folder": "Two"}}),
    );
    let list = |w: &World| -> Vec<String> {
        w.client()
            .ok("library.list", json!({}))
            .as_array()
            .unwrap()
            .iter()
            .map(|g| g["name"].as_str().unwrap().into())
            .collect()
    };

    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    let found = c.ok("quiver.detect", json!({}));
    assert_eq!(
        (&found["found"], &found["path"]),
        (&json!(true), &json!(quiver))
    );
    let installed: Vec<_> = found["games"]
        .as_array()
        .unwrap()
        .iter()
        .map(|g| &g["installed"])
        .collect();
    assert_eq!(installed, [true, true, false]);
    assert!(
        list(&w).is_empty(),
        "nothing is added before the user chooses"
    );
    let elsewhere = c.ok("quiver.detect", json!({"path": w.path("bin")}));
    assert_eq!(
        elsewhere,
        json!({"found": false, "path": null, "games": []})
    );

    let games = c.ok("quiver.import", json!({"ids": ["one"]}));
    assert_eq!(games.as_array().unwrap().len(), 1);
    assert_eq!(
        (&games[0]["source"], &games[0]["play_time"]),
        (&json!("quiver"), &json!(60))
    );
    c.event("library.changed", |g| g[0]["rom"]["status"] == "matched");
    let found = c.ok("quiver.detect", json!({}));
    assert_eq!(found["games"][0]["already_added"], true);

    // "two" was passed over; "three" is a new install.
    write(
        "installs.json",
        json!({"one": one, "two": {"folder": "Two"}, "three": {"folder": "Three"}}),
    );
    c.event("library.changed", |g| g[1]["name"] == "Three");
    assert_eq!(list(&w), ["One", "Three"]);

    c.ok("settings.set", json!({"quiver": {"auto_sync": false}}));
    write("library.json", json!([{"id": "four"}]));
    write("installs.json", json!({"four": {"folder": "Four"}}));
    std::thread::sleep(Duration::from_millis(900));
    assert_eq!(list(&w).len(), 2);
    c.ok("settings.set", json!({"quiver": {"auto_sync": true}}));
    assert_eq!(list(&w).len(), 3);
}

#[test]
fn settings_are_merged_saved_and_announced() {
    let mut w = World::new("settings");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    let s = c.ok(
        "settings.set",
        json!({
            "overlay": {
                "theme": "dmg", "scale": 9.0, "volume": 2.0, "challenges": {"detail": "full", "theme": "arcade"},
            },
            "onboarded": true,
        }),
    );
    assert_eq!(
        (&s["overlay"]["theme"], &s["overlay"]["scale"]),
        (&json!("dmg"), &json!(1.5))
    );
    assert_eq!(s["overlay"]["position"], "top-right");
    assert_eq!(s["overlay"]["opacity"], 0.95, "no f32 noise");
    assert_eq!(s["overlay"]["volume"], 1.0);
    let challenges = &s["overlay"]["challenges"];
    assert_eq!(
        (&challenges["detail"], &challenges["theme"]),
        (&json!("full"), &json!("arcade"))
    );
    assert_eq!(challenges["position"], "bottom-right");
    assert_eq!(c.event("settings.changed", |_| true), s);
    w.stop();
    w.start();
    assert_eq!(w.client().ok("settings.get", json!({})), s);
}

#[test]
fn damaged_files_are_kept_aside() {
    let mut w = World::new("damaged");
    for f in [
        "data/library.json",
        "data/credentials.json",
        "config/settings.json",
    ] {
        fs::create_dir_all(w.path(f).parent().unwrap()).unwrap();
        fs::write(w.path(f), "{\"secret-text\": ").unwrap();
    }
    w.start();
    let mut c = w.client();
    assert_eq!(c.ok("library.list", json!({})), json!([]));
    let g = c.ok("library.add", json!({"name": "New"}));
    assert_eq!(g["support"], "unknown");
    let warnings = c.ok("daemon.status", json!({}))["warnings"].clone();
    assert_eq!(warnings.as_array().unwrap().len(), 3, "{warnings}");
    for f in ["library.json", "settings.json"] {
        let text = format!(
            "{f} was damaged, so Unlockd started a new one. The old file was kept as {f}.bak."
        );
        assert!(
            warnings.as_array().unwrap().contains(&json!(text)),
            "{warnings}"
        );
    }
    // A login may still hold a working token, so it is never set aside.
    let text = json!("The saved login was damaged and was deleted. Log in again.");
    assert!(warnings.as_array().unwrap().contains(&text), "{warnings}");
    let kept = fs::read_dir(w.path("data")).unwrap();
    let kept: Vec<_> = kept.map(|e| e.unwrap().file_name()).collect();
    assert!(
        !kept
            .iter()
            .any(|f| f.to_string_lossy().contains("credentials")),
        "{kept:?}"
    );
    let o = w.ctl(&["status"], "");
    assert!(String::from_utf8_lossy(&o.stdout).contains("Warning: library.json was damaged"));
    w.stop();
    for f in ["data/library.json", "config/settings.json"] {
        assert_eq!(w.read(&format!("{f}.bak")), "{\"secret-text\": ");
        assert!(w.read("log").contains(&format!("{f} is damaged")), "{f}");
    }
    assert!(!w.read("log").contains("secret-text"));
}

/// The soft and hard core size limits in the text of `/proc/PID/limits`.
fn core_limit(limits: &str) -> (String, String) {
    let line = limits.lines().find(|l| l.starts_with("Max core file size"));
    let mut words = line.unwrap().split_whitespace().skip(4).map(String::from);
    (words.next().unwrap(), words.next().unwrap())
}

/// Whether other programs of the same user are kept out of a process's memory.
fn memory_is_private(pid: u32) -> bool {
    use std::os::unix::fs::MetadataExt;
    let mine = fs::metadata("/proc/self/mem").unwrap().uid();
    // The kernel gives the files of a process that must not be dumped to root.
    fs::metadata(format!("/proc/{pid}/mem")).unwrap().uid() != mine
        && fs::File::open(format!("/proc/{pid}/mem")).is_err()
}

#[test]
fn secrets_stay_out_of_core_dumps_but_children_can_dump() {
    use rustix::process::{Resource, Rlimit, getrlimit, setrlimit};
    // Where dumps are off by default, a lost limit would go unnoticed.
    let maximum = getrlimit(Resource::Core).maximum;
    let current = maximum;
    setrlimit(Resource::Core, Rlimit { current, maximum }).unwrap();

    let mut w = World::new("cores");
    // The owner of its memory tells whether a process can be dumped.
    let report = |name: &str| {
        format!(
            "{{ grep '^Max core' /proc/$$/limits; stat -c %u /proc/$$/mem; }} > \"$HOME/{name}.tmp\"
             mv \"$HOME/{name}.tmp\" \"$HOME/{name}\""
        )
    };
    let exe = w.script("home/game.sh", &report("game"));
    let overlay = w.script("overlay", &report("overlay"));
    symlink(&overlay, w.path("bin/unlockd-overlay")).unwrap();
    w.start();
    let pid = w.daemon.as_ref().unwrap().id();
    let limits = |pid: &str| fs::read_to_string(format!("/proc/{pid}/limits")).unwrap();
    let given = core_limit(&limits("self"));
    let own = core_limit(&limits(&pid.to_string()));
    assert_eq!(own, ("0".into(), given.1.clone()));
    if !rustix::process::geteuid().is_root() {
        assert!(memory_is_private(pid));
    }

    let mut c = w.client();
    let g = c.ok("library.add", json!({"name": "G", "executable": exe}));
    c.ok("library.launch", json!({"id": g["id"]}));
    c.ok("overlay.preview", json!({}));
    for child in ["home/game", "home/overlay"] {
        wait_for(child, || w.path(child).exists());
        let text = w.read(child);
        let (limits, owner) = text.trim_end().rsplit_once('\n').unwrap();
        assert_eq!(core_limit(limits), given, "{child}");
        let me = rustix::process::geteuid().as_raw().to_string();
        assert_eq!(owner, me, "{child}");
    }
}

#[test]
fn a_port_belongs_to_the_game_it_was_started_from() {
    let mut w = World::new("launched");
    let (rom, _) = w.known_rom();
    // The launcher ends before the game does, and nothing in the port's name helps.
    let game = w.demo_game("--name 'Port 7' --id port-7 --hash none --wait 5 --hold 20");
    let launcher = w.script(
        "game/launcher.sh",
        &format!("'{}' & exit 0", game.display()),
    );
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.login();
    let g = c.ok(
        "library.add",
        json!({"name": "My Quest", "rom": rom, "executable": launcher}),
    );
    c.ok("library.launch", json!({"id": g["id"]}));
    let s = c.event("session.started", |_| true);
    assert_eq!(s["game"]["id"], g["id"]);
    let u = c.event("achievement.unlocked", |_| true);
    assert_eq!(u["game"]["id"], g["id"], "found through the game's ROM");
    let games = c.ok("library.list", json!({}));
    assert_eq!(games.as_array().unwrap().len(), 1, "{games}");
}

#[test]
fn a_change_that_cannot_be_saved_does_not_happen() {
    if rustix::process::geteuid().is_root() {
        return; // Permissions do not stop root.
    }
    let mut w = World::new("readonly");
    let (rom, _) = w.known_rom();
    w.start();
    let mut c = w.client();
    let g = c.ok("library.add", json!({"name": "One"}));
    let before = c.ok("library.list", json!({}));
    let mode = |m| fs::set_permissions(w.path("data"), fs::Permissions::from_mode(m)).unwrap();
    mode(0o500);
    let id = &g["id"];
    assert_eq!(c.error("library.add", json!({"name": "Two"})), "io");
    assert_eq!(c.error("library.remove", json!({"id": id})), "io");
    assert_eq!(
        c.error("library.link_rom", json!({"id": id, "path": rom})),
        "io"
    );
    let p = json!({"username": "demo", "password": "demo"});
    assert_eq!(c.error("account.login", p), "io");
    assert_eq!(c.ok("library.list", json!({})), before);
    assert_eq!(c.ok("daemon.status", json!({}))["account"], Value::Null);
    mode(0o700);
    c.ok("library.remove", json!({"id": id}));
    assert_eq!(c.ok("library.list", json!({})), json!([]));
}

#[test]
fn hostile_quiver_files_neither_block_nor_overflow() {
    let mut w = World::new("hostile-quiver");
    let quiver = w.path("home/share/com.quiverlauncher.app");
    fs::create_dir_all(&quiver).unwrap();
    let install = json!({"g": {"folder": "Demo Port", "playTime": 1e300, "lastPlayed": -1e300}});
    fs::write(quiver.join("installs.json"), install.to_string()).unwrap();
    let made = Command::new("mkfifo")
        .arg(quiver.join("catalog.json"))
        .status();
    assert!(made.unwrap().success());
    w.start();
    let mut c = w.client();
    let games = c.ok("quiver.import", json!({"ids": ["g"]}));
    let imported = games[0]["play_time"].as_u64().unwrap();
    c.ok("events.subscribe", json!({}));
    for _ in 0..2 {
        let mut port = w
            .command(demo_port().to_str().unwrap())
            .args(["--wait", "3", "--fps", "60", "--frames", "70"])
            .spawn()
            .unwrap();
        c.event("session.ended", |_| true);
        port.wait().unwrap();
    }
    let g = c.ok("library.list", json!({}))[0].clone();
    assert_eq!(g["port_id"], "demo-port");
    assert!(g["play_time"].as_u64().unwrap() > imported);
}

#[test]
fn only_one_daemon_runs_and_the_folder_is_private() {
    let mut w = World::new("single");
    fs::create_dir(w.path("run")).unwrap();
    fs::set_permissions(w.path("run"), fs::Permissions::from_mode(0o755)).unwrap();
    w.start();
    let mode = |p: &str| fs::metadata(w.path(p)).unwrap().permissions().mode() & 0o777;
    assert_eq!((mode("run"), mode("run/daemon.sock")), (0o700, 0o600));
    let second = w.command(DAEMON).output().unwrap();
    assert!(!second.status.success());
    assert!(String::from_utf8_lossy(&second.stderr).contains("already running"));
    // The first one was not disturbed, and a killed one leaves nothing in the way.
    w.client().ok("daemon.status", json!({}));
    w.daemon.as_mut().unwrap().kill().unwrap();
    w.daemon.take().unwrap().wait().unwrap();
    assert!(w.path("run/daemon.sock").exists());
    w.start();
    let mut c = w.client();
    assert_eq!(c.ok("daemon.shutdown", json!({})), Value::Null);
    let mut child = w.daemon.take().unwrap();
    wait_for("the daemon to stop", || child.try_wait().unwrap().is_some());
    assert!(child.wait().unwrap().success());
}

#[test]
fn autostart_writes_and_enables_a_user_unit() {
    let mut w = World::new("autostart");
    w.start();
    let mut c = w.client();
    let state = |enabled: bool| json!({"enabled": enabled, "supported": true});
    assert_eq!(c.ok("autostart.get", json!({})), state(false));
    assert_eq!(c.ok("autostart.set", json!({"enabled": true})), state(true));
    let unit = w.read("home/config/systemd/user/unlockd.service");
    assert!(unit.contains(&format!("ExecStart=\"{DAEMON}\"")), "{unit}");
    assert!(
        w.read("home/systemctl")
            .contains("--user enable unlockd.service")
    );
    assert_eq!(
        c.ok("autostart.set", json!({"enabled": false})),
        state(false)
    );
    assert!(!w.path("home/config/systemd/user/unlockd.service").exists());
}

#[test]
fn autostart_from_an_appimage_starts_the_appimage() {
    let mut w = World::new("appimage");
    let image = w.script("roms/My 100% Unlockd.AppImage", "exit 0");
    let mounted = Path::new(DAEMON).parent().unwrap();
    w.env = vec![("APPIMAGE", image.clone()), ("APPDIR", mounted.into())];
    w.start();
    let mut c = w.client();
    let state = |enabled: bool| json!({"enabled": enabled, "supported": true});
    let unit = |w: &World| w.read("home/config/systemd/user/unlockd.service");
    let line = |p: &Path| format!("ExecStart=\"{}\" daemon\n", p.display()).replace('%', "%%");
    assert_eq!(c.ok("autostart.set", json!({"enabled": true})), state(true));
    assert!(unit(&w).contains(&line(&image)), "{}", unit(&w));

    // Moved: systemd still calls the unit enabled, but it can no longer start.
    let moved = w.path("home/Unlockd.AppImage");
    fs::rename(&image, &moved).unwrap();
    assert_eq!(c.ok("autostart.get", json!({})), state(false));
    let e = c.error("autostart.set", json!({"enabled": true}));
    assert_eq!(e, "not_found", "this daemon only knows the old place");

    // Opened again from the new place.
    w.stop();
    w.env[0].1 = moved.clone();
    w.start();
    let mut c = w.client();
    assert_eq!(c.ok("autostart.get", json!({})), state(false));
    assert_eq!(c.ok("autostart.set", json!({"enabled": true})), state(true));
    assert!(unit(&w).contains(&line(&moved)), "{}", unit(&w));

    // A unit that cannot start can still be turned off.
    fs::remove_file(&moved).unwrap();
    assert_eq!(
        c.ok("autostart.set", json!({"enabled": false})),
        state(false)
    );
    assert_eq!(unit(&w), "");
    assert!(!w.path("home/enabled").exists());
}

#[test]
fn variables_of_another_appimage_are_ignored() {
    let mut w = World::new("foreign-appimage");
    let launcher = w.script("roms/Launcher.AppImage", "exit 0");
    w.env = vec![("APPIMAGE", launcher), ("APPDIR", w.path("bin"))];
    w.start();
    w.client().ok("autostart.set", json!({"enabled": true}));
    let unit = w.read("home/config/systemd/user/unlockd.service");
    assert!(
        unit.contains(&format!("ExecStart=\"{DAEMON}\"\n")),
        "{unit}"
    );
}

#[test]
fn a_preview_needs_no_session_and_accepts_changes() {
    let mut w = World::new("preview");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.ok(
        "overlay.preview",
        json!({"kind": "mastery", "title": "--hint=x"}),
    );
    let t = c.event("overlay.toast", |_| true);
    assert_eq!(
        (&t["kind"], &t["title"]),
        (&json!("mastery"), &json!("--hint=x"))
    );
    c.ok("overlay.preview_challenge", Value::Null);
    let list = c.event("overlay.challenges", |l| l != &json!([]));
    assert_eq!(list[0]["title"], "Feet Off the Floor");
    // Nothing is playing, so there is nothing to turn down.
    c.ok("overlay.sounding", json!({"ms": 100}));
    assert_eq!(c.error("overlay.sounding", json!({})), "bad_request");
    // No overlay is installed here, so the first one also went out as a notification.
    wait_for("a notification", || {
        w.read("home/notifications").contains("-- --hint=x")
    });
    assert_eq!(
        c.error("overlay.preview", json!({"kind": "none"})),
        "bad_request"
    );
}

#[test]
fn the_web_key_is_checked_kept_apart_and_forgotten() {
    let mut w = World::new("web-key");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    let mut said = String::new();
    let mut ask = |c: &mut Client, method: &str, p: Value| {
        let v = c.request(method, p);
        said += &v.to_string();
        v
    };
    let good = json!({"key": mock::WEB_KEY});
    let v = ask(&mut c, "account.set_web_key", good.clone());
    assert_eq!(v["error"]["code"], "not_logged_in");
    c.login();
    let v = ask(&mut c, "profile.get", json!({}));
    assert_eq!(v["error"]["code"], "no_web_key");
    for (key, code) in [
        (json!("wrong-key-123"), "auth_failed"),
        (json!("two wrong-key-123"), "bad_request"),
        (json!("  "), "bad_request"),
        (json!(["wrong-key-123"]), "bad_request"),
    ] {
        let v = ask(&mut c, "account.set_web_key", json!({"key": key}));
        assert_eq!(v["error"]["code"], code, "{key}");
    }
    let v = ask(&mut c, "account.set_web_key", json!({}));
    assert_eq!(v["error"]["code"], "bad_request");
    let v = ask(&mut c, "daemon.status", json!({}));
    assert_eq!(v["result"]["account"]["web_api"], false);

    // Pasted with a line end.
    let pasted = json!({"key": format!("{}\n", mock::WEB_KEY)});
    let v = ask(&mut c, "account.set_web_key", pasted);
    assert_eq!(v["result"]["web_api"], true);
    c.event("account.changed", |a| a["web_api"] == true);
    let file = w.path("data/credentials.json");
    let mode = fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
    assert_eq!(w.json("data/credentials.json")["web_key"], mock::WEB_KEY);
    let agent = &w.server.calls("GetUserProfile")[0].user_agent;
    assert!(agent.starts_with("Unlockd/"), "{agent}");

    // Errors have fixed texts, whatever the server or the network says.
    let echo = format!("{{\"message\": \"{} is not valid\"}}", mock::WEB_KEY);
    for (status, code) in [(401, "auth_failed"), (403, "auth_failed"), (500, "network")] {
        for call in ["GetUserProfile", "GetUserSummary"] {
            w.server.set_answer(call, status, &echo);
        }
        let v = ask(&mut c, "profile.get", json!({"fresh": true}));
        assert_eq!(v["error"]["code"], code);
    }
    w.server.set_online(false);
    let v = ask(&mut c, "profile.games", json!({}));
    assert_eq!(v["error"]["code"], "network");
    w.server.set_online(true);
    w.server.clear_answers();

    // It survives a restart, the check of the token and logging in again.
    w.stop();
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    wait_for("the login check", || w.server.calls("login2").len() == 2);
    c.login();
    let v = ask(&mut c, "daemon.status", json!({}));
    assert_eq!(v["result"]["account"]["web_api"], true);
    assert!(c.ok("profile.games", json!({})).is_array());

    let v = ask(&mut c, "account.set_web_key", json!({"key": null}));
    assert_eq!(v["result"]["web_api"], false);
    assert!(w.json("data/credentials.json").get("web_key").is_none());
    let v = ask(&mut c, "profile.games", json!({}));
    assert_eq!(v["error"]["code"], "no_web_key");

    let v = c.web_key();
    said += &v.to_string();
    c.ok("account.logout", json!({}));
    assert!(!file.exists());
    c.login();
    let v = c.ok("daemon.status", json!({}));
    assert_eq!(v["account"]["web_api"], false);
    w.stop();

    said += &w.read("log");
    said += &json!(c.events).to_string();
    for secret in [mock::WEB_KEY, "wrong-key-123"] {
        assert!(!said.contains(secret), "{secret} got out: {said}");
    }
}

#[test]
fn a_login_from_before_web_keys_still_works() {
    let mut w = World::new("old-login");
    fs::create_dir_all(w.path("data")).unwrap();
    let old = json!({"username": "demo", "token": mock::TOKEN, "account": {
        "username": "demo", "display_name": "demo", "avatar_url": null, "points": 1, "softcore_points": 2}});
    fs::write(w.path("data/credentials.json"), old.to_string()).unwrap();
    w.start();
    let account = w.client().ok("daemon.status", json!({}))["account"].clone();
    assert_eq!(
        (&account["username"], &account["web_api"]),
        (&json!("demo"), &json!(false))
    );
}

#[test]
fn the_profile_is_read_however_the_server_spells_it() {
    let mut w = World::new("spelling");
    w.start();
    let mut c = w.client();
    c.web_key();
    let summary = r#"{"user": "demo", "UserPic": "/UserPic/demo.png", "MemberSince": "2016-01-02 00:43:04",
        "RichPresenceMsg": null, "TotalPoints": "1200", "totalSoftcorePoints": 34, "TotalTruePoints": "2500.0",
        "Motto": 7, "Rank": "12", "TotalRanked": 900, "LastGame": [], "LastGameID": "9001", "Awarded": {"x": [1]}}"#;
    w.server.set_answer("GetUserSummary", 200, summary);
    let url = w.server.url();
    assert_eq!(
        c.ok("profile.get", json!({})),
        json!({"username": "demo", "avatar_url": format!("{url}/UserPic/demo.png"), "motto": "7",
            "member_since": 1_451_695_384_000_i64, "softcore_points": 34, "points": 1200, "true_points": 2500,
            "rank": {"position": 12, "of": 900}, "rich_presence": null,
            "last_game": {"game_id": 9001, "title": "Demo Quest", "icon_url": format!("{url}/Images/9001.png")}})
    );

    // The summary is known to be slow. The profile alone lacks the rank.
    w.server.set_answer("GetUserSummary", 504, "<html>");
    let p = c.ok("profile.get", json!({"fresh": true}));
    assert_eq!((&p["username"], &p["rank"]), (&json!("demo"), &Value::Null));
    assert_eq!(p["member_since"], 1_707_557_400_000_i64);

    let progress = r#"{"Count": "2", "total": "2", "Results": [
        {"GameID": "5", "Title": "Older", "ImageIcon": "/Images/5.png", "ConsoleID": 3, "ConsoleName": "SNES/Super Famicom",
         "MaxPossible": "10", "NumAwarded": "4", "NumAwardedHardcore": 0, "MostRecentAwardedDate": "2023-10-27T02:52:34+00:00",
         "HighestAwardKind": "beaten-softcore", "HighestAwardDate": "2023-10-27T04:52:34+02:00"},
        {"gameId": 6, "title": "Newer", "imageIcon": null, "consoleId": 999, "consoleName": "New/Thing", "maxPossible": 3,
         "numAwarded": 3, "numAwardedHardcore": "3", "mostRecentAwardedDate": "2024-02-29T00:00:00.000000Z",
         "highestAwardKind": "something-new", "highestAwardDate": "0000-00-00 00:00:00"}]}"#;
    w.server
        .set_answer("GetUserCompletionProgress", 200, progress);
    assert_eq!(
        c.ok("profile.games", json!({})),
        json!([
            {"ra": {"game_id": 6, "title": "Newer", "icon_url": null}, "console": {"id": 999, "name": "New/Thing"},
             "total": 3, "unlocked": 3, "unlocked_hardcore": 3, "last_unlock_at": 1_709_164_800_000_i64,
             "award": null, "award_at": null},
            {"ra": {"game_id": 5, "title": "Older", "icon_url": format!("{url}/Images/5.png")},
             "console": {"id": 3, "name": "Super Nintendo"}, "total": 10, "unlocked": 4, "unlocked_hardcore": 0,
             "last_unlock_at": 1_698_375_154_000_i64, "award": "beaten-softcore", "award_at": 1_698_375_154_000_i64},
        ])
    );
    w.server
        .set_answer("GetUserCompletionProgress", 200, r#"{"Results": []}"#);
    assert_eq!(c.ok("profile.games", json!({"fresh": true})), json!([]));
    // An account without games says so. This says nothing.
    for nothing in ["[]", "null", "{}"] {
        w.server
            .set_answer("GetUserCompletionProgress", 200, nothing);
        let p = json!({"fresh": true});
        assert_eq!(c.error("profile.games", p), "network", "{nothing}");
    }
}

#[test]
fn games_and_achievements_are_shown_without_their_logic() {
    let mut w = World::new("details");
    w.collection();
    w.start();
    let mut c = w.client();
    c.web_key();
    let url = w.server.url();
    let mut said = Vec::new();

    let games = c.ok("profile.games", json!({}));
    let titles: Vec<_> = games
        .as_array()
        .unwrap()
        .iter()
        .map(|g| &g["ra"]["title"])
        .collect();
    assert_eq!(titles.len(), 9, "those with an unlock");
    assert_eq!(titles[0], "Lantern of Ossel");
    let award = |title: &str| {
        let game = games
            .as_array()
            .unwrap()
            .iter()
            .find(|g| g["ra"]["title"] == title);
        game.unwrap()["award"].clone()
    };
    assert_eq!(award("Copper Canyon Rally"), "completed");
    assert_eq!(award("Moth Kingdom"), "mastered");
    assert_eq!(award("Gravel Saints"), Value::Null);

    let set = c.ok("ra.set", json!({"game_id": 9002}));
    assert_eq!(set["ra"]["icon_url"], format!("{url}/Images/9002.png"));
    assert_eq!(set["boxart_url"], format!("{url}/Images/box9002.png"));
    assert_eq!(set["title_url"], format!("{url}/Images/title9002.png"));
    assert_eq!(set["screenshot_url"], format!("{url}/Images/play9002.png"));
    assert_eq!(
        (&set["unlocked"], &set["players"]),
        (&json!(15), &json!(18_420))
    );
    // 24 achievements, 1100 and 2700 seconds each in the mock.
    assert_eq!(
        (&set["median_beat"], &set["median_complete"]),
        (&json!(26_400), &json!(64_800))
    );
    let first = &set["achievements"][0];
    assert_eq!(first["title"], "First Light");
    assert_eq!(first["type"], "progression");
    assert_eq!(first["unlocks"], 17_683, "96 % of the players");
    assert!((first["rarity"].as_f64().unwrap() - 96.0).abs() < 0.01);
    assert!(first["unlocked_at"].as_i64().unwrap() > 1_700_000_000_000);
    assert_eq!(
        first["badge_locked_url"],
        format!("{url}/Badge/900200_lock.png")
    );
    assert_eq!(set["achievements"][23]["unlocked"], false);
    said.push(set);
    let empty = c.ok("ra.set", json!({"game_id": 9012}));
    assert_eq!(empty["achievements"], json!([]));
    assert_eq!(empty["screenshot_url"], Value::Null, "a stand-in is none");
    assert_eq!(c.error("ra.set", json!({"game_id": 4})), "not_found");
    assert_eq!(c.error("ra.set", json!({})), "bad_request");

    // The set was just read, and it knows all of this.
    let asked = w.server.requests().len();
    let d = c.ok(
        "achievement.detail",
        json!({"id": 900_200, "game_id": 9002}),
    );
    assert_eq!(
        d,
        json!({"id": 900_200, "author": "Mock", "created_at": 1_707_557_400_000_i64,
            "modified_at": 1_707_557_400_000_i64, "unlocks": 17_683, "unlocks_hardcore": 8841, "players": 18_420})
    );
    assert_eq!(w.server.requests().len(), asked);
    for (id, game) in [(1, 9002), (900_200, 4)] {
        let p = json!({"id": id, "game_id": game});
        assert_eq!(c.error("achievement.detail", p), "not_found");
    }
    assert_eq!(
        c.error("achievement.detail", json!({"id": 900_200})),
        "bad_request"
    );

    assert_eq!(c.ok("daemon.status", json!({}))["community"], true);
    let recent = c.ok("achievement.recent", json!({"id": 900_200}));
    let recent = recent.as_array().unwrap();
    assert_eq!(recent.len(), 12);
    assert!(recent.is_sorted_by_key(|u| -u["at"].as_i64().unwrap()));
    let user = recent[0]["user"].as_str().unwrap();
    assert_eq!(recent[0]["avatar_url"], format!("{url}/UserPic/{user}.png"));
    assert_eq!(c.error("achievement.recent", json!({"id": 1})), "not_found");
    said.push(d);

    // 45 comments by people and one by the site, the oldest.
    let (mut offset, mut talk) = (json!(0), Vec::new());
    while !offset.is_null() {
        let page = c.ok(
            "achievement.comments",
            json!({"id": 900_204, "offset": offset}),
        );
        offset = page["next"].clone();
        let page = page["comments"].as_array().unwrap().clone();
        assert!((1..=20).contains(&page.len()));
        talk.extend(page);
    }
    assert_eq!(talk.len(), 45);
    assert!(talk.is_sorted_by_key(|c| -c["at"].as_i64().unwrap()));
    assert!(talk.iter().all(|c| c["user"] != "Server"));
    let markup = "<b>Bold</b> of you to put this here & not warn anybody.";
    assert!(
        talk.iter().any(|c| c["text"] == markup),
        "passed on as it is"
    );
    let none = c.ok("achievement.comments", json!({"id": 900_201}));
    assert_eq!(none, json!({"comments": [], "total": 0, "next": null}));
    let long = json!({"Total": 2, "Results": [
        {"User": "a", "Submitted": "2024-07-31T11:22:23.000000Z", "CommentText": "é".repeat(9000)},
        {"user": "Server", "submitted": "2024-07-30T11:22:23Z", "commentText": "x"}]});
    w.server.set_answer("GetComments", 200, &long.to_string());
    let page = c.ok("achievement.comments", json!({"id": 900_202}));
    assert_eq!(page["total"], 1);
    assert_eq!(page["comments"][0]["at"], 1_722_424_943_000_i64);
    assert_eq!(
        page["comments"][0]["text"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        2001
    );

    let week = c.ok("achievement.week", json!({}));
    assert_eq!(week["achievement"]["id"], mock::WEEKLY);
    assert_eq!(week["ra"]["title"], "The Clockwork Orchard");
    assert_eq!(week["console_name"], "Nintendo 64");
    assert!(week["starts_at"].as_i64().unwrap() > 1_700_000_000_000);
    let badge = format!("{url}/Badge/{}.png", mock::WEEKLY);
    assert_eq!(week["achievement"]["badge_url"], badge);
    assert!(week["achievement"]["unlocks"].is_u64());
    said.push(week);
    w.server.set_answer(
        "GetAchievementOfTheWeek",
        200,
        r#"{"Achievement": {"ID": null}, "StartAt": null}"#,
    );
    assert_eq!(
        c.ok("achievement.week", json!({"fresh": true})),
        Value::Null
    );

    said.push(c.ok("profile.unlocks", json!({})));
    let said = json!(said).to_string() + &w.read("log") + &w.read("data/credentials.json");
    for logic in ["0xH", "MemAddr", "memaddr", "@Number"] {
        assert!(!said.contains(logic), "{logic} got out");
    }
}

#[test]
fn a_game_has_its_own_comments_and_masters() {
    let mut w = World::new("game-community");
    // The achievement and the game share a number, but not what is said about them.
    w.server
        .comment(9001, "okapi", 1_720_000_000, "About the achievement");
    w.server
        .game_comment(9001, "Server", 1_720_000_000, "Set revised");
    for i in 1..=25 {
        let text = format!("Number {i}");
        w.server
            .game_comment(9001, "lowtide", 1_720_000_000 + i, &text);
    }
    w.start();
    let mut c = w.client();
    c.web_key();
    let url = w.server.url();

    let page = c.ok("ra.comments", json!({"game_id": 9001}));
    assert_eq!(page["comments"].as_array().unwrap().len(), 20);
    assert_eq!(
        page["comments"][0],
        json!({"user": "lowtide", "avatar_url": format!("{url}/UserPic/lowtide.png"),
            "at": 1_720_000_025_000_i64, "text": "Number 25"})
    );
    let page = c.ok(
        "ra.comments",
        json!({"game_id": 9001, "offset": page["next"]}),
    );
    assert_eq!(page["comments"][4]["text"], "Number 1");
    assert_eq!(page["comments"].as_array().unwrap().len(), 5);
    assert_eq!(page["next"], Value::Null);
    let page = c.ok("achievement.comments", json!({"id": 9001}));
    assert_eq!(page["comments"][0]["text"], "About the achievement");
    assert_eq!(page["total"], 1);

    let rows: Vec<_> = (0..12)
        .map(|i| {
            json!({"User": format!("p{i}"), "ULID": "x", "NumAchievements": 5, "TotalScore": "186",
                "LastAward": format!("2023-06-{:02} 14:43:18", i + 1)})
        })
        .collect();
    w.server
        .set_answer("GetGameRankAndScore", 200, &json!(rows).to_string());
    let masters = c.ok("ra.masters", json!({"game_id": 9001}));
    assert_eq!(masters.as_array().unwrap().len(), 10);
    assert_eq!(
        masters[0],
        json!({"user": "p11", "avatar_url": format!("{url}/UserPic/p11.png"), "at": 1_686_580_998_000_i64})
    );
    w.server.clear_answers();

    w.collection();
    let fresh = |game: u32| json!({"game_id": game, "fresh": true});
    let masters = c.ok("ra.masters", fresh(9002));
    assert_eq!(masters.as_array().unwrap().len(), 10);
    assert!(
        masters
            .as_array()
            .unwrap()
            .is_sorted_by_key(|m| -m["at"].as_i64().unwrap())
    );
    assert_eq!(c.ok("ra.masters", fresh(9011)), json!([]), "too few");
    assert_eq!(c.error("ra.masters", fresh(4)), "not_found");
}

/// Every page of unlocks, checking that each one follows the last.
fn all_unlocks(w: &World, c: &mut Client) -> Vec<Value> {
    let (mut before, mut all) = (json!(null), Vec::<Value>::new());
    loop {
        let asked = w.server.requests().len();
        let page = c.ok("profile.unlocks", json!({"before": before}));
        assert!(w.server.requests().len() - asked <= 17, "too many requests");
        let unlocks = page["unlocks"].as_array().unwrap();
        if let Some(before) = before.as_i64() {
            assert!(unlocks.iter().all(|u| u["at"].as_i64().unwrap() < before));
        }
        all.extend(unlocks.iter().cloned());
        assert!(all.is_sorted_by_key(|u| -u["at"].as_i64().unwrap()));
        if page["next"].is_null() {
            return all;
        }
        assert!(before.is_null() || page["next"].as_i64() < before.as_i64());
        before = page["next"].clone();
    }
}

#[test]
fn unlocks_are_paged_back_to_the_first_one() {
    let mut w = World::new("unlocks");
    w.collection();
    w.start();
    let mut c = w.client();
    c.web_key();
    let all = all_unlocks(&w, &mut c);
    let ids: std::collections::HashSet<_> = all
        .iter()
        .map(|u| u["achievement"]["id"].as_u64().unwrap() as u32)
        .collect();
    assert_eq!(ids, w.server.unlocked().into_iter().collect());
    let latest = &all[0];
    assert_eq!(latest["ra"]["title"], "Lantern of Ossel");
    assert_eq!(latest["console_name"], "Super Nintendo");
    assert_eq!(latest["achievement"]["unlocked"], true);
    assert_eq!(latest["achievement"]["unlocked_at"], latest["at"]);
    assert!(all.iter().any(|u| u["hardcore"] == true));
    let rarity: Vec<_> = all
        .iter()
        .map(|u| u["achievement"]["rarity"].as_f64().unwrap())
        .collect();
    for (low, high) in [
        (0.0, 1.0),
        (1.0, 5.0),
        (5.0, 20.0),
        (20.0, 50.0),
        (50.0, 100.0),
    ] {
        assert!(
            rarity.iter().any(|r| (low..high).contains(r)),
            "{low} to {high} %"
        );
    }

    // Without the numbers of a game, its unlocks still show.
    w.server.set_answer("GetGameProgression", 500, "");
    c.ok("account.set_web_key", json!({"key": mock::WEB_KEY}));
    let asked = w.server.calls("GetGameProgression").len();
    let page = c.ok("profile.unlocks", json!({}));
    assert_eq!(page["unlocks"][0]["achievement"]["rarity"], Value::Null);
    assert_eq!(
        w.server.calls("GetGameProgression").len(),
        asked + 1,
        "gave up after one"
    );
}

#[test]
fn unlocks_in_both_modes_count_once_and_full_answers_are_split() {
    let mut w = World::new("busy-month");
    let mut game = mock::demo_game();
    let model = game.achievements[1].clone();
    game.achievements = (1..=640)
        .map(|id| mock::MockAchievement {
            id,
            ..model.clone()
        })
        .collect();
    w.server.set_games(vec![game]);
    let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
    // One every hour. The server answers with 500 at most, and some come twice.
    for id in 1..=640_u32 {
        let when = now - 3600 * u64::from(id);
        w.server.unlock_at(id, when, false);
        if id % 4 == 0 {
            w.server.unlock_at(id, when, true);
        }
    }
    w.start();
    let mut c = w.client();
    c.web_key();
    let all = all_unlocks(&w, &mut c);
    let ids: Vec<_> = all
        .iter()
        .map(|u| u["achievement"]["id"].as_u64().unwrap())
        .collect();
    assert_eq!(
        ids,
        (1..=640).collect::<Vec<_>>(),
        "the latest first, each one once"
    );
    assert_eq!(all.iter().filter(|u| u["hardcore"] == true).count(), 160);
}

#[test]
fn web_answers_are_kept_until_something_changes_them() {
    let mut w = World::new("web-cache");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.web_key();
    let asked = |w: &World| {
        [
            "GetUserSummary",
            "GetGameInfoAndUserProgress",
            "GetGameProgression",
            "GetComments",
        ]
        .map(|call| w.server.calls(call).len())
    };
    let ask = |c: &mut Client, fresh: bool| {
        c.ok("profile.get", json!({"fresh": fresh}));
        c.ok("achievement.comments", json!({"id": 101, "fresh": fresh}));
        c.ok("ra.set", json!({"game_id": 9001, "fresh": fresh}))
    };
    ask(&mut c, false);
    ask(&mut c, false);
    assert_eq!(asked(&w), [1, 1, 1, 1]);
    ask(&mut c, true);
    assert_eq!(asked(&w), [2, 2, 1, 2], "medians hardly change");

    // An answer from before the award arrives must not stay.
    w.server.hold("awardachievement");
    let mut port = w
        .command(demo_port().to_str().unwrap())
        .args(["--wait", "5", "--fps", "120", "--frames", "120"])
        .spawn()
        .unwrap();
    let u = c.event("achievement.unlocked", |_| true);
    assert_eq!(u["achievement"]["id"], 101);
    assert_eq!(ask(&mut c, false)["unlocked"], 0, "not there yet");
    port.wait().unwrap();
    c.event("session.ended", |_| true);
    w.server.release("awardachievement");
    // The server has the award before the daemon hears so. Until then nothing is kept.
    let mut set = Value::Null;
    wait_for("answers to be kept again", || {
        let before = asked(&w);
        set = ask(&mut c, false);
        asked(&w) == before
    });
    assert_eq!(set["unlocked"], 1);
    let settled = asked(&w);
    assert_eq!(settled[3], 2, "an unlock changes no comments");

    // Another key, or the same one again, starts over.
    c.ok("account.set_web_key", json!({"key": mock::WEB_KEY}));
    ask(&mut c, false);
    assert_eq!(asked(&w), settled.map(|n| n + 1));
}

#[test]
fn other_peoples_activity_is_not_even_asked_for() {
    let mut w = World::new("community");
    // Any server but one on this machine. The name exists nowhere, and every attempt to reach
    // it ends at this proxy, which hangs up.
    let proxy = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", proxy.local_addr().unwrap());
    let attempts = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let count = attempts.clone();
    std::thread::spawn(move || {
        for _ in proxy.incoming() {
            count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
    });
    w.env = vec![
        ("UNLOCKD_RA_HOST", "https://ra.invalid".into()),
        ("HTTPS_PROXY", address.into()),
    ];
    let login = json!({"username": "demo", "token": "t", "web_key": mock::WEB_KEY, "account": {
        "username": "demo", "display_name": "demo", "avatar_url": null, "points": 1, "softcore_points": 2}});
    fs::create_dir_all(w.path("data")).unwrap();
    fs::write(w.path("data/credentials.json"), login.to_string()).unwrap();
    w.start();
    let mut c = w.client();
    let attempts = || attempts.load(std::sync::atomic::Ordering::SeqCst);
    wait_for("the login check", || {
        c.ok("daemon.status", json!({}))["server"] == "offline"
    });
    assert_eq!(c.ok("daemon.status", json!({}))["community"], false);
    let before = attempts();
    assert!(before > 0);
    let p = json!({"id": 101, "game_id": 9001, "fresh": true});
    for method in [
        "achievement.recent",
        "achievement.comments",
        "ra.comments",
        "ra.masters",
    ] {
        assert_eq!(c.error(method, p.clone()), "unsupported");
    }
    assert_eq!(attempts(), before);
    // The rest of the web API is not affected.
    let p = json!({"id": 101, "game_id": 9001});
    assert_eq!(c.error("achievement.detail", p), "network");
    assert_eq!(attempts(), before + 1);
}

#[test]
fn the_web_api_is_asked_one_question_at_a_time() {
    let mut w = World::new("web-lane");
    w.collection();
    w.start();
    w.client().web_key();
    w.server
        .set_call_delay("GetGameInfoAndUserProgress", Duration::from_millis(150));
    std::thread::scope(|s| {
        for id in [9002, 9003, 9004, 9005, 9002, 9003] {
            let mut c = w.client();
            s.spawn(move || c.ok("ra.set", json!({"game_id": id})));
        }
    });
    assert_eq!(w.server.web_overlap(), 1);
    let sent = w.server.calls("GetGameInfoAndUserProgress").len();
    assert_eq!(sent, 4, "those who ask the same share the answer");
    let web = |r: &mock::MockRequest| r.params.contains_key("y");
    let times: Vec<_> = w
        .server
        .requests()
        .into_iter()
        .filter(web)
        .map(|r| r.at)
        .collect();
    assert!(
        times
            .windows(2)
            .all(|t| t[1] - t[0] >= Duration::from_millis(200))
    );

    // Told to slow down, it waits as long as it was asked to.
    let mut c = w.client();
    w.server.throttle(1, 1);
    let start = Instant::now();
    c.ok("achievement.recent", json!({"id": 900_200}));
    assert!(start.elapsed() >= Duration::from_secs(1));
    // Too long for a person: an answer at once, and peace for the server.
    w.server.throttle(1, 3600);
    let start = Instant::now();
    assert_eq!(
        c.error("achievement.recent", json!({"id": 900_201})),
        "network"
    );
    let sent = w.server.requests().len();
    assert_eq!(
        c.error("achievement.recent", json!({"id": 900_201})),
        "network"
    );
    assert!(start.elapsed() < Duration::from_secs(2));
    assert_eq!(w.server.requests().len(), sent);
    c.ok("ra.set", json!({"game_id": 9002}));
}

#[test]
fn nothing_is_asked_with_a_key_after_logging_out() {
    let mut w = World::new("web-logout");
    w.start();
    let mut c = w.client();
    c.web_key();
    // Three questions in a line, and the server thinks about the first one.
    w.server.hold("GetUserSummary");
    let mut waiting = w.client();
    for (id, method) in ["profile.get", "profile.games", "achievement.week"]
        .iter()
        .enumerate()
    {
        let line = json!({"id": id, "method": method}).to_string() + "\n";
        waiting.stream.get_mut().write_all(line.as_bytes()).unwrap();
    }
    wait_for("the question", || {
        w.server.calls("GetUserSummary").len() == 1
    });
    // Nor does logging out wait for a key that is being checked.
    let mut checking = w.client();
    let line = json!({"id": 1, "method": "account.set_web_key", "params": {"key": "other"}});
    let line = line.to_string() + "\n";
    checking
        .stream
        .get_mut()
        .write_all(line.as_bytes())
        .unwrap();
    std::thread::sleep(Duration::from_millis(200));
    let start = Instant::now();
    c.ok("account.logout", json!({}));
    assert!(start.elapsed() < Duration::from_secs(1));
    let web = |w: &World| {
        let all = w.server.requests();
        all.iter().filter(|r| r.call.starts_with("Get")).count()
    };
    let before = web(&w);
    w.server.release("GetUserSummary");
    assert!(checking.read()["error"].is_object());
    std::thread::sleep(Duration::from_millis(800));
    assert_eq!(web(&w), before);
    assert!(!w.path("data/credentials.json").exists());
}

#[test]
fn an_answer_about_something_else_is_not_an_empty_account() {
    let mut w = World::new("web-notice");
    w.collection();
    w.start();
    let mut c = w.client();
    c.web_key();
    let notice = r#"{"message": "Service temporarily unavailable"}"#;
    for call in ["GetUserCompletionProgress", "GetAchievementsEarnedBetween"] {
        w.server.set_answer(call, 200, notice);
    }
    assert_eq!(c.error("profile.games", json!({})), "network");
    assert_eq!(c.error("profile.unlocks", json!({})), "network");
    w.server.clear_answers();
    assert!(
        !c.ok("profile.games", json!({}))
            .as_array()
            .unwrap()
            .is_empty()
    );
    let page = c.ok("profile.unlocks", json!({}));
    assert!(!page["unlocks"].as_array().unwrap().is_empty());
}

#[test]
fn a_slow_web_api_holds_up_neither_games_nor_other_clients() {
    let mut w = World::new("web-slow");
    w.start();
    let mut c = w.client();
    c.ok("events.subscribe", json!({}));
    c.web_key();
    w.server
        .set_call_delay("GetUserSummary", Duration::from_secs(20));
    let mut waiting = w.client();
    waiting
        .stream
        .get_mut()
        .write_all(b"{\"id\": 1, \"method\": \"profile.get\"}\n")
        .unwrap();
    wait_for("the question", || {
        w.server.calls("GetUserSummary").len() == 1
    });
    let start = Instant::now();
    c.ok("daemon.status", json!({}));
    c.ok("settings.set", json!({"onboarded": true}));
    assert!(start.elapsed() < Duration::from_secs(1));
    let mut port = w
        .command(demo_port().to_str().unwrap())
        .args(["--wait", "5", "--fps", "120", "--frames", "120"])
        .spawn()
        .unwrap();
    c.event("achievement.unlocked", |_| true);
    wait_for("the award", || !w.server.unlocked().is_empty());
    port.wait().unwrap();
    let start = Instant::now();
    w.stop();
    assert!(start.elapsed() < Duration::from_secs(8));
}

#[test]
fn the_web_api_adds_to_the_achievements_of_a_game() {
    let mut w = World::new("enriched");
    let (rom, _) = w.known_rom();
    w.server.unlock_at(102, 1_720_000_000, false);
    w.start();
    let mut c = w.client();
    c.login();
    let id = c.ok("library.add", json!({"name": "Quest", "rom": rom}))["id"].clone();
    let plain = c.ok("game.achievements", json!({"id": id}));
    assert_eq!(plain["achievements"][1]["unlocked"], true);
    assert_eq!(plain["achievements"][1]["unlocked_at"], Value::Null);
    assert_eq!(plain["median_beat"], Value::Null);
    assert_eq!(plain["boxart_url"], Value::Null);
    assert!(
        !w.server
            .requests()
            .iter()
            .any(|r| r.params.contains_key("y"))
    );

    c.ok("account.set_web_key", json!({"key": mock::WEB_KEY}));
    let rich = c.ok("game.achievements", json!({"id": id}));
    assert_eq!(
        rich["achievements"][1]["unlocked_at"],
        1_720_000_000_000_i64
    );
    let boxart = rich["boxart_url"].as_str().unwrap();
    assert!(boxart.contains("/Images/box"), "{boxart}");
    // 72.5 % of 2000.
    assert_eq!(rich["achievements"][1]["unlocks"], 1450);
    assert_eq!(rich["achievements"][0]["unlocked_at"], Value::Null);
    assert_eq!(
        (
            &rich["players"],
            &rich["median_beat"],
            &rich["median_complete"]
        ),
        (&json!(2000), &json!(5500), &json!(13_500))
    );

    for (status, body) in [(401, "{}"), (500, "<html>"), (200, "[]")] {
        w.server
            .set_answer("GetGameInfoAndUserProgress", status, body);
        let p = json!({"id": id, "fresh": true});
        assert_eq!(c.ok("game.achievements", p), plain, "{status} {body}");
    }
}

#[test]
fn the_command_line_client_works() {
    let mut w = World::new("ctl");
    let text = |o: &Output| {
        String::from_utf8_lossy(&o.stdout).into_owned() + &String::from_utf8_lossy(&o.stderr)
    };
    let o = w.ctl(&["status"], "");
    assert_eq!(o.status.code(), Some(3));
    assert!(text(&o).contains("not running"));
    assert_eq!(w.ctl(&["frobnicate"], "").status.code(), Some(2));

    let (rom, _) = w.known_rom();
    w.start();
    let o = w.ctl(&["achievements", "x"], "");
    assert!(text(&o).contains("no game matches"), "{}", text(&o));
    let o = w.ctl(&["login", "demo", "demo"], "");
    assert_eq!(
        o.status.code(),
        Some(2),
        "passwords are refused as arguments"
    );
    let o = w.ctl(&["login", "demo"], "nope\n");
    assert_eq!(o.status.code(), Some(1));
    let o = w.ctl(&["login"], "demo\ndemo\n");
    assert!(text(&o).contains("Logged in as demo"), "{}", text(&o));

    // A relative path is resolved where the user is.
    let o = w
        .command(CTL)
        .current_dir(w.path("roms"))
        .args(["add", "Quest One", "--rom", "demo.sfc"])
        .output()
        .unwrap();
    assert!(text(&o).contains("ROM recognised"), "{}", text(&o));
    w.ctl(&["add", "Quest Two"], "");
    let o = w.ctl(&["unlink", "quest"], "");
    assert!(text(&o).contains("several games"), "{}", text(&o));
    let o = w.ctl(&["link", "two", rom.to_str().unwrap()], "");
    assert!(text(&o).contains("ROM recognised"), "{}", text(&o));
    let o = w.ctl(&["achievements", "one"], "");
    assert!(text(&o).contains("[ ] Out the Door (5)"), "{}", text(&o));
    let o = w.ctl(&["--json", "games"], "");
    let games: Value = serde_json::from_slice(&o.stdout).unwrap();
    assert_eq!(games.as_array().unwrap().len(), 2);
    let o = w.ctl(&["unlink", "Quest Two"], "");
    assert!(o.status.success() && rom.exists());
    assert!(text(&w.ctl(&["profile"], "")).contains("unlockctl web-key"));
    let o = w.ctl(&["web-key", mock::WEB_KEY], "");
    assert_eq!(o.status.code(), Some(2), "keys are refused as arguments");
    assert!(!text(&o).contains(mock::WEB_KEY));
    let o = w.ctl(&["web-key"], "nope\n");
    assert_eq!(o.status.code(), Some(1));
    assert!(text(&o).contains("rejected"), "{}", text(&o));
    let o = w.ctl(&["web-key"], &format!("{}\n", mock::WEB_KEY));
    assert!(o.status.success(), "{}", text(&o));
    assert!(!text(&o).contains(mock::WEB_KEY));
    w.server.unlock_at(101, 1_720_000_000, false);
    let o = w.ctl(&["profile"], "");
    assert!(text(&o).contains("demo: 5 softcore points"), "{}", text(&o));
    assert!(text(&o).contains("Demo Quest: 1 of 5"), "{}", text(&o));
    let o = w.ctl(&["--json", "profile"], "");
    let profile: Value = serde_json::from_slice(&o.stdout).unwrap();
    assert_eq!(profile["profile"]["rank"]["position"], 4821);
    assert_eq!(profile["games"][0]["unlocked"], 1);
    assert!(text(&w.ctl(&["web-key", "--forget"], "")).contains("forgotten"));
    let o = w.ctl(&["settings", "overlay.theme", "arcade"], "");
    assert!(text(&o).contains("overlay.theme = arcade"), "{}", text(&o));
    let o = w.ctl(&["settings", "overlay.colour", "red"], "");
    assert_eq!(o.status.code(), Some(2));
    assert!(text(&w.ctl(&["status"], "")).contains("Account: demo"));
    assert!(text(&w.ctl(&["logout"], "")).contains("Logged out"));
    assert!(text(&w.ctl(&["achievements", "one"], "")).contains("unlockctl login"));
    assert!(w.ctl(&["shutdown"], "").status.success());
    let mut child = w.daemon.take().unwrap();
    wait_for("the daemon to stop", || child.try_wait().unwrap().is_some());
}
