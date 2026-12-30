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
    c.event("overlay.toast", |t| t["title"] == "Roll Credits");
    c.event("overlay.toast", |t| t["kind"] == "mastery");
    let s = c.event("session.updated", |s| s["unlocked"] == 5);
    assert_eq!((&s["state"], &s["total"]), (&json!("active"), &json!(5)));
    wait_for("the awards", || w.server.unlocked().len() == 5);
    for award in w.server.calls("awardachievement") {
        assert_eq!(award.params["h"], "0", "casual only");
    }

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
        json!({"overlay": {"theme": "dmg", "scale": 9.0}, "onboarded": true}),
    );
    assert_eq!(
        (&s["overlay"]["theme"], &s["overlay"]["scale"]),
        (&json!("dmg"), &json!(1.5))
    );
    assert_eq!(s["overlay"]["position"], "top-right");
    assert_eq!(s["overlay"]["opacity"], 0.95, "no f32 noise");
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
    // No overlay is installed here, so it also went out as a notification.
    wait_for("a notification", || {
        w.read("home/notifications").contains("-- --hint=x")
    });
    assert_eq!(
        c.error("overlay.preview", json!({"kind": "none"})),
        "bad_request"
    );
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
