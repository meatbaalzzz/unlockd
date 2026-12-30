//! Command line client for the Unlockd daemon.

use std::fmt::Write as _;
use std::io::{self, BufRead, IsTerminal, Write};
use std::path::PathBuf;
use std::process::ExitCode;

use rustix::termios::{self, LocalModes, OptionalActions};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use unlockd_daemon::VERSION;
use unlockd_daemon::client::{Client, ClientError};
use unlockd_daemon::error::Code;
use unlockd_daemon::paths::runtime_dir;
use unlockd_types::{
    Account, AchievementSet, Award, Game, Profile, ProfileGame, QuiverGame, RomStatus, ServerState,
    Session, SessionState, Status, Support,
};

const HELP: &str = "\
Usage: unlockctl [--json] <command>

Account
  status                       Account, running games and server state
  login [USERNAME]             Log in; the password is asked for or read from stdin
  logout                       Forget the saved login
  web-key [--forget]           Save your web API key, from your settings on
                               retroachievements.org; asked for or read from stdin
  profile                      Your points and games (needs the web API key)

Library (GAME is an id or part of a name)
  games                        List your games
  add NAME [--exe FILE] [--rom FILE] [--kind recomp|decomp|port] [--console ID]
  link GAME ROM                Link a game to its ROM
  unlink GAME                  Remove a game from the library; its files stay
  launch GAME                  Start a native game
  achievements GAME            List a game's achievements

Quiver Launcher
  quiver [--path DIR]          Show the games Quiver has
  quiver import all|ID...      Add them to the library

Other
  watch                        Print events until interrupted
  preview                      Show a sample notification
  settings [KEY VALUE]         Show settings, or change one: overlay.theme dmg
  autostart [on|off]           Start the daemon at login
  shutdown                     Stop the daemon

  --json                       Print the daemon's answer as JSON
";

enum Failure {
    Usage(String),
    Client(ClientError),
    Other(String),
}

impl From<ClientError> for Failure {
    fn from(e: ClientError) -> Self {
        Self::Client(e)
    }
}

impl From<io::Error> for Failure {
    fn from(e: io::Error) -> Self {
        Self::Other(e.to_string())
    }
}

type Outcome<T = ()> = Result<T, Failure>;

fn main() -> ExitCode {
    let mut args: Vec<String> = Vec::new();
    for a in std::env::args_os().skip(1) {
        match a.into_string() {
            Ok(a) => args.push(a),
            Err(_) => return fail("arguments must be valid UTF-8", 2),
        }
    }
    let json = take_flag(&mut args, "--json");
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h") || args[0] == "help" {
        print(HELP);
        return ExitCode::SUCCESS;
    }
    if args[0] == "--version" || args[0] == "-V" {
        print(&format!("unlockctl {VERSION}\n"));
        return ExitCode::SUCCESS;
    }
    let command = args.remove(0);
    match run(&command, args, json) {
        Ok(()) => ExitCode::SUCCESS,
        Err(Failure::Usage(m)) => fail(&format!("{m}\nTry: unlockctl --help"), 2),
        Err(Failure::Client(ClientError::NotRunning)) => {
            fail(&ClientError::NotRunning.to_string(), 3)
        }
        Err(Failure::Client(ClientError::Api(e))) if e.code == Code::NotLoggedIn => {
            fail("not logged in. Log in with: unlockctl login", 1)
        }
        Err(Failure::Client(ClientError::Api(e))) if e.code == Code::NoWebKey => fail(
            "this needs your web API key. Add it with: unlockctl web-key",
            1,
        ),
        Err(Failure::Client(e)) => fail(&e.to_string(), 1),
        Err(Failure::Other(m)) => fail(&m, 1),
    }
}

fn fail(message: &str, code: u8) -> ExitCode {
    let _ = writeln!(io::stderr(), "unlockctl: {message}");
    ExitCode::from(code)
}

/// Unlike println!, survives `unlockctl games | head`.
fn print(text: &str) {
    if io::stdout().write_all(text.as_bytes()).is_err() {
        std::process::exit(0);
    }
}

fn usage(m: impl Into<String>) -> Failure {
    Failure::Usage(m.into())
}

fn take_flag(args: &mut Vec<String>, name: &str) -> bool {
    let before = args.len();
    args.retain(|a| a != name);
    args.len() != before
}

fn take_option(args: &mut Vec<String>, name: &str) -> Outcome<Option<String>> {
    let Some(at) = args.iter().position(|a| a == name) else {
        return Ok(None);
    };
    if at + 1 >= args.len() {
        return Err(usage(format!("{name} needs a value")));
    }
    args.remove(at);
    Ok(Some(args.remove(at)))
}

fn positional<const N: usize>(args: Vec<String>, what: &str) -> Outcome<[String; N]> {
    if let Some(unknown) = args.iter().find(|a| a.starts_with("--")) {
        return Err(usage(format!("unknown option {unknown}")));
    }
    args.try_into()
        .map_err(|_| usage(format!("expected {what}")))
}

/// The daemon has another working directory.
fn absolute(path: &str) -> Outcome<PathBuf> {
    std::path::absolute(path).map_err(|e| Failure::Other(format!("{path}: {e}")))
}

fn parse<T: DeserializeOwned>(v: Value) -> Outcome<T> {
    serde_json::from_value(v)
        .map_err(|_| Failure::Other("the daemon speaks another version; restart it".into()))
}

struct Ctl {
    client: Client,
    json: bool,
}

fn run(command: &str, mut args: Vec<String>, json: bool) -> Outcome {
    const COMMANDS: &[&str] = &[
        "status",
        "login",
        "logout",
        "web-key",
        "profile",
        "games",
        "add",
        "link",
        "unlink",
        "launch",
        "achievements",
        "quiver",
        "watch",
        "preview",
        "settings",
        "autostart",
        "shutdown",
    ];
    if !COMMANDS.contains(&command) {
        return Err(usage(format!("unknown command '{command}'")));
    }
    let client = Client::connect(&runtime_dir()?.join("daemon.sock"))?;
    let mut ctl = Ctl { client, json };
    match command {
        "status" => {
            positional::<0>(args, "no arguments")?;
            let v = ctl.client.call("daemon.status", Value::Null)?;
            ctl.show(v, status_text)
        }
        "login" => ctl.login(args),
        "logout" => {
            positional::<0>(args, "no arguments")?;
            ctl.simple("account.logout", Value::Null, "Logged out.\n")
        }
        "web-key" => ctl.web_key(args),
        "profile" => {
            positional::<0>(args, "no arguments")?;
            let profile = ctl.client.call("profile.get", Value::Null)?;
            let games = ctl.client.call("profile.games", Value::Null)?;
            if json {
                print(&format!(
                    "{:#}\n",
                    json!({"profile": profile, "games": games})
                ));
                return Ok(());
            }
            print(&profile_text(&parse(profile)?, &parse::<Vec<_>>(games)?));
            Ok(())
        }
        "games" => {
            positional::<0>(args, "no arguments")?;
            let v = ctl.client.call("library.list", Value::Null)?;
            ctl.show(v, games_text)
        }
        "add" => {
            let mut p = json!({});
            for (flag, key) in [("--exe", "executable"), ("--rom", "rom")] {
                if let Some(v) = take_option(&mut args, flag)? {
                    p[key] = json!(absolute(&v)?);
                }
            }
            if let Some(kind) = take_option(&mut args, "--kind")? {
                p["kind"] = json!(kind);
            }
            if let Some(id) = take_option(&mut args, "--console")? {
                let id: u32 = id
                    .parse()
                    .map_err(|_| usage("--console needs a RetroAchievements console id"))?;
                p["console_id"] = json!(id);
            }
            let [name] = positional(args, "one NAME")?;
            p["name"] = json!(name);
            let v = ctl.client.call("library.add", p)?;
            ctl.show(v, |g: Game| format!("Added {}\n", game_line(&g)))
        }
        "link" => {
            let [game, rom] = positional(args, "GAME and ROM")?;
            let game = ctl.find_game(&game)?;
            let p = json!({"id": game.id, "path": absolute(&rom)?});
            let v = ctl.client.call("library.link_rom", p)?;
            ctl.show(v, |g: Game| format!("{}\n", game_line(&g)))
        }
        "unlink" => {
            let [game] = positional(args, "one GAME")?;
            let game = ctl.find_game(&game)?;
            let done = format!("Removed {}. Its files were not touched.\n", game.name);
            ctl.simple("library.remove", json!({"id": game.id}), &done)
        }
        "launch" => {
            let [game] = positional(args, "one GAME")?;
            let game = ctl.find_game(&game)?;
            let done = format!("Started {}.\n", game.name);
            ctl.simple("library.launch", json!({"id": game.id}), &done)
        }
        "achievements" => {
            let [game] = positional(args, "one GAME")?;
            let game = ctl.find_game(&game)?;
            let v = ctl
                .client
                .call("game.achievements", json!({"id": game.id}))?;
            ctl.show(v, achievements_text)
        }
        "quiver" => ctl.quiver(args),
        "watch" => {
            positional::<0>(args, "no arguments")?;
            ctl.watch()
        }
        "preview" => {
            positional::<0>(args, "no arguments")?;
            ctl.simple(
                "overlay.preview",
                Value::Null,
                "Sent a sample notification.\n",
            )
        }
        "settings" => ctl.settings(args),
        "autostart" => {
            let v = match args.as_slice() {
                [] => ctl.client.call("autostart.get", Value::Null)?,
                [v] if v == "on" || v == "off" => ctl
                    .client
                    .call("autostart.set", json!({"enabled": v == "on"}))?,
                _ => return Err(usage("expected on or off")),
            };
            ctl.show(v, |v: Value| {
                match (v["supported"] == true, v["enabled"] == true) {
                    (false, _) => "Not available: this needs a systemd user session.\n",
                    (_, true) => "The daemon starts at login.\n",
                    (_, false) => "The daemon does not start at login.\n",
                }
                .into()
            })
        }
        "shutdown" => {
            positional::<0>(args, "no arguments")?;
            ctl.simple("daemon.shutdown", Value::Null, "The daemon is stopping.\n")
        }
        _ => unreachable!("checked against COMMANDS"),
    }
}

impl Ctl {
    fn show<T: DeserializeOwned>(&self, v: Value, text: impl FnOnce(T) -> String) -> Outcome {
        if self.json {
            print(&format!("{v:#}\n"));
        } else {
            print(&text(parse(v)?));
        }
        Ok(())
    }

    fn simple(&mut self, method: &str, params: Value, done: &str) -> Outcome {
        let v = self.client.call(method, params)?;
        self.show(v, |_: Value| done.into())
    }

    /// An exact id or name wins; otherwise the text must fit a single game.
    fn find_game(&mut self, text: &str) -> Outcome<Game> {
        let games: Vec<Game> = parse(self.client.call("library.list", Value::Null)?)?;
        if let Some(g) = games.iter().find(|g| g.id == text) {
            return Ok(g.clone());
        }
        let wanted = text.to_lowercase();
        let named = |exact: bool| -> Vec<&Game> {
            games
                .iter()
                .filter(|g| {
                    [Some(&g.name), g.project.as_ref()]
                        .into_iter()
                        .flatten()
                        .map(|n| n.to_lowercase())
                        .any(|n| {
                            if exact {
                                n == wanted
                            } else {
                                n.contains(&wanted)
                            }
                        })
                })
                .collect()
        };
        let mut found = named(true);
        if found.is_empty() {
            found = named(false);
        }
        match found[..] {
            [g] => Ok(g.clone()),
            [] => Err(Failure::Other(format!(
                "no game matches '{text}'. See: unlockctl games"
            ))),
            _ => {
                let mut m = format!("'{text}' matches several games; use the id:");
                for g in found {
                    let _ = write!(m, "\n  {}  {}", g.id, title(&g.name, g.project.as_deref()));
                }
                Err(Failure::Other(m))
            }
        }
    }

    fn login(&mut self, args: Vec<String>) -> Outcome {
        let mut args = args.into_iter();
        let username = match args.next() {
            Some(u) if !u.starts_with("--") => u,
            Some(_) => return Err(usage("the password is never taken from the command line")),
            None => {
                eprint!("RetroAchievements username: ");
                read_line()?
            }
        };
        if args.next().is_some() {
            return Err(usage(
                "expected only a USERNAME; the password is asked for or read from stdin",
            ));
        }
        let password = read_secret("Password: ")?;
        let p = json!({"username": username, "password": password});
        let v = self.client.call("account.login", p)?;
        self.show(v, |a: Account| {
            format!(
                "Logged in as {} ({} softcore points).\n",
                a.display_name, a.softcore_points
            )
        })
    }

    fn web_key(&mut self, mut args: Vec<String>) -> Outcome {
        let forget = take_flag(&mut args, "--forget");
        if !args.is_empty() {
            return Err(usage("the key is never taken from the command line"));
        }
        if forget {
            let p = json!({"key": null});
            return self.simple("account.set_web_key", p, "The web API key was forgotten.\n");
        }
        let key = read_secret("Web API key: ")?;
        self.simple(
            "account.set_web_key",
            json!({"key": key}),
            "The web API key was saved.\n",
        )
    }

    fn quiver(&mut self, mut args: Vec<String>) -> Outcome {
        let path = take_option(&mut args, "--path")?;
        if args.first().is_some_and(|a| a == "import") {
            if path.is_some() {
                return Err(usage(
                    "to import from another folder run: unlockctl settings quiver.path DIR",
                ));
            }
            let mut ids = args.split_off(1);
            if ids.is_empty() {
                return Err(usage("expected 'all' or ids from: unlockctl quiver"));
            }
            if ids == ["all"] {
                let v = self.client.call("quiver.detect", Value::Null)?;
                let games: Vec<QuiverGame> = parse(v["games"].clone())?;
                ids = games
                    .into_iter()
                    .filter(|g| g.installed)
                    .map(|g| g.id)
                    .collect();
            }
            let v = self.client.call("quiver.import", json!({"ids": ids}))?;
            return self.show(v, games_text);
        }
        positional::<0>(args, "'import' or nothing")?;
        let p = match path {
            Some(p) => json!({"path": absolute(&p)?}),
            None => Value::Null,
        };
        let v = self.client.call("quiver.detect", p)?;
        let (found, dir) = (v["found"] == true, v["path"].clone());
        if !found && !self.json {
            print("Quiver was not found.\n");
            return Ok(());
        }
        if self.json {
            print(&format!("{v:#}\n"));
            return Ok(());
        }
        let games: Vec<QuiverGame> = parse(v["games"].clone())?;
        let mut out = format!("Quiver at {}\n", dir.as_str().unwrap_or("?"));
        for g in &games {
            let console = g.console.as_ref().map_or("unknown", |c| c.name.as_str());
            let state = match (g.already_added, g.installed) {
                (true, _) => "added",
                (_, true) => "installed",
                _ => "not installed",
            };
            let rom = g.rom_path.as_deref().unwrap_or("none found");
            let _ = writeln!(
                out,
                "\n{}\n  id {}\n  {console}, {state}\n  ROM: {rom}",
                title(&g.name, g.project.as_deref()),
                g.id,
            );
        }
        print(&out);
        Ok(())
    }

    fn settings(&mut self, args: Vec<String>) -> Outcome {
        let v = match args.as_slice() {
            [] => self.client.call("settings.get", Value::Null)?,
            [key, value] => {
                let value = serde_json::from_str(value).unwrap_or_else(|_| json!(value));
                let patch = key.rsplit('.').fold(value, |v, k| json!({ k: v }));
                // Unknown keys are ignored by the daemon, which would look like success.
                let current = self.client.call("settings.get", Value::Null)?;
                if current
                    .pointer(&format!("/{}", key.replace('.', "/")))
                    .is_none()
                {
                    return Err(usage(format!("there is no setting '{key}'")));
                }
                self.client.call("settings.set", patch)?
            }
            _ => return Err(usage("expected KEY VALUE")),
        };
        self.show(v, |v: Value| {
            let mut out = String::new();
            flatten(&v, "", &mut out);
            out
        })
    }

    fn watch(&mut self) -> Outcome {
        self.client.call("events.subscribe", Value::Null)?;
        loop {
            let e = self.client.next_event()?;
            if self.json {
                print(&format!("{e}\n"));
            } else {
                print(&format!("{}\n", event_text(&e)));
            }
        }
    }
}

fn read_line() -> io::Result<String> {
    let mut line = String::new();
    io::stdin().lock().read_line(&mut line)?;
    Ok(line.trim_end_matches(['\n', '\r']).to_string())
}

/// Asks a person, or takes a line from a program.
fn read_secret(prompt: &str) -> io::Result<String> {
    if !io::stdin().is_terminal() {
        return read_line();
    }
    eprint!("{prompt}");
    let secret = read_hidden();
    eprintln!();
    secret
}

/// Reads a line without echo, and restores the terminal even on Ctrl+C.
fn read_hidden() -> io::Result<String> {
    let stdin = io::stdin();
    let old = termios::tcgetattr(&stdin)?;
    let mut hidden = old.clone();
    hidden.local_modes.remove(LocalModes::ECHO);
    let mut signals = signal_hook::iterator::Signals::new([
        signal_hook::consts::SIGINT,
        signal_hook::consts::SIGTERM,
    ])?;
    let restore = old.clone();
    std::thread::spawn(move || {
        if signals.forever().next().is_some() {
            let _ = termios::tcsetattr(io::stdin(), OptionalActions::Now, &restore);
            eprintln!();
            std::process::exit(130);
        }
    });
    termios::tcsetattr(&stdin, OptionalActions::Flush, &hidden)?;
    let line = read_line();
    termios::tcsetattr(&stdin, OptionalActions::Now, &old)?;
    line
}

fn title(name: &str, project: Option<&str>) -> String {
    match project {
        Some(p) if p != name => format!("{name} ({p})"),
        _ => name.into(),
    }
}

fn game_line(g: &Game) -> String {
    let support = match g.support {
        Support::Live => "playing now",
        Support::Ready => "ready",
        Support::Waiting => "waiting for the port",
        Support::Unsupported => "console without achievements",
        Support::Unknown => "support unknown",
    };
    let rom = match g.rom.as_ref().map(|r| r.status) {
        None => "no ROM",
        Some(RomStatus::Matched) => "ROM recognised",
        Some(RomStatus::Unmatched) => "ROM not recognised",
        Some(RomStatus::Missing) => "ROM missing",
        Some(RomStatus::Unverified) => "ROM not checked yet",
    };
    let console = g.console.as_ref().map_or("unknown console", |c| &c.name);
    format!(
        "{}\n  id {}\n  {console}, {support}, {rom}",
        title(&g.name, g.project.as_deref()),
        g.id
    )
}

fn games_text(games: Vec<Game>) -> String {
    if games.is_empty() {
        return "No games yet. Try: unlockctl quiver, or unlockctl add\n".into();
    }
    games.iter().map(|g| game_line(g) + "\n").collect()
}

fn session_line(s: &Session) -> String {
    let name = s.ra.as_ref().map_or(&s.port_name, |r| &r.title);
    let state = match s.state {
        SessionState::Identifying => "identifying the game".into(),
        SessionState::Loading => "loading achievements".into(),
        SessionState::Active => format!("{} of {} achievements", s.unlocked, s.total),
        SessionState::NoSet => "no achievements for this game".into(),
        SessionState::NotLoggedIn => "not logged in".into(),
        SessionState::Error => format!("error: {}", s.message.as_deref().unwrap_or("unknown")),
    };
    format!("{name}: {state}")
}

fn status_text(s: Status) -> String {
    let mut out = format!("Unlockd {}\n", s.version);
    let _ = match &s.account {
        Some(a) => writeln!(
            out,
            "Account: {} ({} softcore points)",
            a.display_name, a.softcore_points
        ),
        None => writeln!(out, "Account: not logged in"),
    };
    let server = match s.server {
        ServerState::Online => "online",
        ServerState::Offline => "offline",
        ServerState::Unknown => "not contacted yet",
    };
    let _ = writeln!(out, "RetroAchievements: {server}");
    for w in &s.warnings {
        let _ = writeln!(out, "Warning: {w}");
    }
    if s.sessions.is_empty() {
        out.push_str("No game is running.\n");
    }
    for s in &s.sessions {
        let _ = writeln!(out, "Playing {}", session_line(s));
    }
    out
}

fn profile_text(p: &Profile, games: &[ProfileGame]) -> String {
    let mut out = format!(
        "{}: {} softcore points, {} hardcore points",
        p.username, p.softcore_points, p.points
    );
    if let Some(r) = p.rank {
        let _ = write!(out, ", hardcore rank {} of {}", r.position, r.of);
    }
    out.push('\n');
    for g in games {
        let award = match g.award {
            Some(Award::BeatenSoftcore | Award::BeatenHardcore) => ", beaten",
            Some(Award::Completed) => ", completed",
            Some(Award::Mastered) => ", mastered",
            None => "",
        };
        let _ = writeln!(
            out,
            "{}: {} of {}{award} ({})",
            g.ra.title, g.unlocked, g.total, g.console.name
        );
    }
    out
}

fn achievements_text(set: AchievementSet) -> String {
    let mut out = format!(
        "{}: {} of {} unlocked, {} of {} points\n",
        set.ra.title,
        set.unlocked,
        set.achievements.len(),
        set.earned_points,
        set.total_points
    );
    for a in &set.achievements {
        let mark = if a.unlocked { 'x' } else { ' ' };
        let _ = writeln!(
            out,
            "[{mark}] {} ({})\n    {}",
            a.title, a.points, a.description
        );
    }
    out
}

fn event_text(e: &Value) -> String {
    let name = e["event"].as_str().unwrap_or("?");
    let data = &e["data"];
    let detail = match name {
        "session.started" | "session.updated" | "session.ended" => {
            serde_json::from_value::<Session>(data.clone())
                .map(|s| session_line(&s))
                .unwrap_or_default()
        }
        "achievement.unlocked" => format!(
            "{} ({})",
            data["achievement"]["title"].as_str().unwrap_or("?"),
            data["achievement"]["points"]
        ),
        "overlay.toast" => format!(
            "{}: {}",
            data["title"].as_str().unwrap_or("?"),
            data["description"].as_str().unwrap_or("?")
        ),
        "overlay.challenges" => {
            let list = data.as_array().map_or(&[][..], Vec::as_slice);
            let titles = list.iter().filter_map(|c| c["title"].as_str());
            titles.collect::<Vec<_>>().join(", ")
        }
        "library.changed" => format!("{} games", data.as_array().map_or(0, Vec::len)),
        "account.changed" if data.is_null() => "logged out".into(),
        "account.changed" => data["display_name"].as_str().unwrap_or("?").into(),
        "server.changed" => data.as_str().unwrap_or("?").into(),
        _ => String::new(),
    };
    format!("{name}  {detail}").trim_end().into()
}

fn flatten(v: &Value, prefix: &str, out: &mut String) {
    match v {
        Value::Object(o) => {
            for (k, v) in o {
                let key = if prefix.is_empty() {
                    k.clone()
                } else {
                    format!("{prefix}.{k}")
                };
                flatten(v, &key, out);
            }
        }
        Value::String(s) => _ = writeln!(out, "{prefix} = {s}"),
        v => _ = writeln!(out, "{prefix} = {v}"),
    }
}
