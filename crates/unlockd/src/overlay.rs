//! Decides how a toast reaches the screen: through the overlay process, which only runs
//! while it is needed, or as a desktop notification where an overlay is impossible. The
//! challenges in progress go the same way, but only to an overlay: as notifications they
//! would be noise.

use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, SyncSender, channel, sync_channel};
use std::time::{Duration, Instant};

use rustix::process::{Pid, Signal, getpgid, kill_process_group};
use unlockd_types::{Challenge, Toast};

use crate::log;
use crate::paths::{is_executable, which};
use crate::process::{contain, spawn_detached, spawn_vital};
use crate::server::{Conn, Hub, event_line};

/// Exit status with which the overlay says the compositor has no layer shell.
const UNSUPPORTED: i32 = 3;
/// How long a challenge that is only a sample stays.
const SAMPLE: Duration = Duration::from_secs(8);

#[derive(Debug, Clone)]
pub struct Config {
    /// `UNLOCKD_OVERLAY_BIN`; otherwise next to the daemon, then in `PATH`.
    pub program: Option<PathBuf>,
    /// How long the overlay stays after the last session or preview.
    pub linger: Duration,
    /// Pause after a crash before trying again.
    pub retry: Duration,
    /// How long a new overlay may take to subscribe before its toasts go elsewhere.
    pub startup: Duration,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            program: std::env::var_os("UNLOCKD_OVERLAY_BIN").map(PathBuf::from),
            linger: Duration::from_secs(15),
            retry: Duration::from_secs(30),
            startup: Duration::from_secs(8),
        }
    }

    fn find(&self) -> Option<PathBuf> {
        if let Some(p) = &self.program {
            return is_executable(p).then(|| p.clone());
        }
        let beside = std::env::current_exe()
            .ok()
            .map(|p| p.with_file_name("unlockd-overlay"));
        beside
            .filter(|p| is_executable(p))
            .or_else(|| which("unlockd-overlay"))
    }
}

enum Msg {
    Sessions(usize),
    Enabled(bool),
    Toast { toast: Toast, preview: bool },
    Challenges(Vec<Challenge>),
    PreviewChallenge(Challenge),
    Subscribed(Arc<Conn>),
    Exited(Option<i32>),
    Stop(SyncSender<()>),
}

pub struct Overlay(Sender<Msg>);

impl Overlay {
    pub fn start(config: Config, hub: Arc<Hub>, enabled: bool) -> std::io::Result<Self> {
        let (tx, rx) = channel();
        let mut s = Supervisor {
            config,
            hub,
            tx: tx.clone(),
            enabled,
            sessions: 0,
            child: None,
            stop_at: None,
            retry_at: None,
            unsupported: false,
            challenges: Vec::new(),
            sample: None,
        };
        spawn_vital("overlay", move || s.run(&rx))?;
        Ok(Self(tx))
    }

    fn send(&self, m: Msg) {
        // Only fails while the daemon is exiting.
        let _ = self.0.send(m);
    }

    /// Reports how many ports are connected.
    pub fn sessions(&self, n: usize) {
        self.send(Msg::Sessions(n));
    }
    pub fn enable(&self, on: bool) {
        self.send(Msg::Enabled(on));
    }
    pub fn toast(&self, toast: Toast) {
        self.send(Msg::Toast {
            toast,
            preview: false,
        });
    }
    /// Shows a toast even without a session.
    pub fn preview(&self, toast: Toast) {
        self.send(Msg::Toast {
            toast,
            preview: true,
        });
    }
    /// The challenges in progress in every game. Replaces the previous list.
    pub fn challenges(&self, list: Vec<Challenge>) {
        self.send(Msg::Challenges(list));
    }
    /// Shows a challenge for a few seconds, even without a session.
    pub fn preview_challenge(&self, challenge: Challenge) {
        self.send(Msg::PreviewChallenge(challenge));
    }
    pub fn subscribed(&self, conn: Arc<Conn>) {
        self.send(Msg::Subscribed(conn));
    }
    pub fn stop(&self) {
        let (tx, rx) = sync_channel(1);
        self.send(Msg::Stop(tx));
        let _ = rx.recv_timeout(Duration::from_secs(1));
    }
}

struct Child {
    group: Pid,
    state: ChildState,
}

enum ChildState {
    /// Running but not subscribed yet. Holds the toasts it would otherwise miss.
    Starting {
        until: Instant,
        held: Vec<Toast>,
    },
    Ready,
    /// Told to quit. Killed at `kill_at`; `held` is for the next one.
    Stopping {
        kill_at: Instant,
        held: Vec<Toast>,
    },
}

struct Supervisor {
    config: Config,
    hub: Arc<Hub>,
    tx: Sender<Msg>,
    enabled: bool,
    sessions: usize,
    child: Option<Child>,
    stop_at: Option<Instant>,
    retry_at: Option<Instant>,
    /// Asked again for every new session, since the user may change desktops.
    unsupported: bool,
    challenges: Vec<Challenge>,
    /// A challenge to look at, and when it goes away.
    sample: Option<(Challenge, Instant)>,
}

impl Supervisor {
    fn run(&mut self, rx: &Receiver<Msg>) {
        loop {
            let msg = match self.deadline() {
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                Some(at) => rx.recv_timeout(at.saturating_duration_since(Instant::now())),
            };
            match msg {
                Ok(Msg::Stop(done)) => {
                    if let Some(c) = &self.child {
                        signal(c.group, Signal::TERM);
                    }
                    let _ = done.send(());
                    return;
                }
                Ok(m) => {
                    contain(|| self.handle(m));
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.check_deadlines();
        }
    }

    fn deadline(&self) -> Option<Instant> {
        let child = self.child.as_ref().and_then(|c| match &c.state {
            ChildState::Starting { until, held } if !held.is_empty() => Some(*until),
            ChildState::Stopping { kill_at, .. } => Some(*kill_at),
            _ => None,
        });
        let sample = self.sample.as_ref().map(|(_, until)| *until);
        [child, self.stop_at, sample].into_iter().flatten().min()
    }

    fn check_deadlines(&mut self) {
        let now = Instant::now();
        if self.sample.as_ref().is_some_and(|(_, until)| *until <= now) {
            self.sample = None;
            self.send_challenges();
        }
        if self.stop_at.is_some_and(|t| t <= now) {
            self.stop_at = None;
            self.stop_child();
        }
        let Some(child) = &mut self.child else { return };
        match &mut child.state {
            ChildState::Starting { until, held } if *until <= now => {
                for t in std::mem::take(held) {
                    notify(&t);
                }
            }
            ChildState::Stopping { kill_at, .. } if *kill_at <= now => {
                *kill_at = now + Duration::from_secs(60);
                signal(child.group, Signal::KILL);
            }
            _ => {}
        }
    }

    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Sessions(n) => {
                let before = std::mem::replace(&mut self.sessions, n);
                if n > before {
                    self.unsupported = false;
                    self.stop_at = None;
                    self.ensure_child();
                } else if n == 0 && before > 0 {
                    self.stop_at = Some(Instant::now() + self.config.linger);
                }
            }
            Msg::Enabled(on) => {
                self.enabled = on;
                if !on {
                    self.stop_at = None;
                    self.stop_child();
                } else if self.sessions > 0 {
                    self.ensure_child();
                }
            }
            Msg::Toast { toast, preview } => self.show(toast, preview),
            Msg::Challenges(list) => {
                if self.challenges != list {
                    self.challenges = list;
                    self.send_challenges();
                }
            }
            Msg::PreviewChallenge(challenge) => {
                self.keep_for_preview();
                self.sample = Some((challenge, Instant::now() + SAMPLE));
                self.send_challenges();
            }
            Msg::Subscribed(conn) => {
                // Even an empty list, for an overlay that comes back with an old one.
                conn.send(event_line("overlay.challenges", &self.shown_challenges()));
                let Some(child) = &mut self.child else { return };
                if let ChildState::Starting { held, .. } = &mut child.state
                    && belongs_to(&conn, child.group)
                {
                    for t in held.drain(..) {
                        conn.send(event_line("overlay.toast", &t));
                    }
                    child.state = ChildState::Ready;
                }
            }
            Msg::Exited(status) => self.child_exited(status),
            Msg::Stop(_) => unreachable!("handled by run"),
        }
    }

    fn show(&mut self, toast: Toast, preview: bool) {
        if !self.enabled && !preview {
            return;
        }
        self.keep_for_preview();
        // An overlay that is starting gets its copy once it is ready, so skip it here.
        let waiting = self.child.as_ref().and_then(|c| match c.state {
            ChildState::Ready => None,
            _ => Some(c.group),
        });
        self.hub.emit_if("overlay.toast", &toast, |conn| {
            waiting.is_none_or(|group| !belongs_to(conn, group))
        });
        if !self.enabled {
            return;
        }
        match self.child.as_mut().map(|c| &mut c.state) {
            Some(ChildState::Ready) => {}
            Some(ChildState::Starting { held, until }) if Instant::now() < *until => {
                held.push(toast);
            }
            Some(ChildState::Stopping { held, .. }) => held.push(toast),
            Some(ChildState::Starting { .. }) | None => notify(&toast),
        }
    }

    /// Has an overlay running for something that may come without a session.
    fn keep_for_preview(&mut self) {
        if self.enabled {
            if self.sessions == 0 {
                self.stop_at = Some(Instant::now() + self.config.linger);
            }
            self.ensure_child();
        }
    }

    fn shown_challenges(&self) -> Vec<&Challenge> {
        let sample = self.sample.iter().map(|(c, _)| c);
        self.challenges.iter().chain(sample).collect()
    }

    /// Always the whole list, so that whoever missed one is right again with the next. An
    /// overlay that is still starting gets it when it subscribes.
    fn send_challenges(&self) {
        self.hub
            .emit("overlay.challenges", &self.shown_challenges());
    }

    fn ensure_child(&mut self) {
        let resting = self.retry_at.is_some_and(|t| Instant::now() < t);
        if !self.enabled || self.child.is_some() || self.unsupported || resting {
            return;
        }
        let Some(program) = self.config.find() else {
            return;
        };
        let tx = self.tx.clone();
        let spawned = spawn_detached(&mut Command::new(&program), move |status| {
            let _ = tx.send(Msg::Exited(status.and_then(|s| s.code())));
        });
        match spawned.map(|pid| Pid::from_raw(pid as i32)) {
            Ok(Some(group)) => {
                self.child = Some(Child {
                    group,
                    state: ChildState::Starting {
                        until: Instant::now() + self.config.startup,
                        held: Vec::new(),
                    },
                });
            }
            Ok(None) => {}
            Err(e) => {
                log!("warning: cannot start the overlay: {e}");
                self.retry_at = Some(Instant::now() + self.config.retry);
            }
        }
    }

    fn stop_child(&mut self) {
        let Some(child) = &mut self.child else { return };
        if !matches!(child.state, ChildState::Stopping { .. }) {
            signal(child.group, Signal::TERM);
            child.state = ChildState::Stopping {
                kill_at: Instant::now() + Duration::from_secs(2),
                held: Vec::new(),
            };
        }
    }

    fn child_exited(&mut self, code: Option<i32>) {
        let Some(child) = self.child.take() else {
            return;
        };
        let held = match child.state {
            ChildState::Stopping { held, .. } => {
                if self.sessions > 0 || !held.is_empty() {
                    self.ensure_child();
                }
                if let Some(ChildState::Starting { held: next, .. }) =
                    self.child.as_mut().map(|c| &mut c.state)
                {
                    *next = held;
                    return;
                }
                held
            }
            ChildState::Starting { held, .. } => {
                self.note_failure(code);
                held
            }
            ChildState::Ready => {
                self.note_failure(code);
                Vec::new()
            }
        };
        if self.enabled {
            held.iter().for_each(notify);
        }
    }

    fn note_failure(&mut self, code: Option<i32>) {
        if code == Some(UNSUPPORTED) {
            self.unsupported = true;
            log!("the desktop has no layer shell; using notifications instead of the overlay");
        } else {
            self.retry_at = Some(Instant::now() + self.config.retry);
            match code {
                Some(c) => log!("warning: the overlay exited with status {c}"),
                None => log!("warning: the overlay was killed"),
            }
        }
    }
}

/// The overlay may be started by a wrapper, so compare process groups rather than pids.
fn belongs_to(conn: &Conn, group: Pid) -> bool {
    conn.pid.is_some_and(|p| getpgid(Some(p)) == Ok(group))
}

fn signal(group: Pid, s: Signal) {
    // Fails only if the process is already gone.
    let _ = kill_process_group(group, s);
}

fn notify(toast: &Toast) {
    let body = match toast.points {
        Some(p) => format!("{} ({p})", toast.description),
        None => toast.description.clone(),
    };
    // Notification bodies accept markup.
    let body = body
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let mut cmd = Command::new("notify-send");
    cmd.args(["--app-name=Unlockd", "--", &toast.title, &body]);
    if let Err(e) = spawn_detached(&mut cmd, |_| {}) {
        log!("warning: cannot show a notification with notify-send: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::{TestDir, test_dir};
    use std::fs;

    /// An overlay that records each start and then does what the test asks for.
    fn fixture(name: &str, script: &str) -> (Config, PathBuf, TestDir) {
        let dir = test_dir(name);
        let program = dir.join("overlay");
        let log = dir.join("starts");
        let text = format!("#!/bin/sh\necho $$ >> '{}'\n{script}\n", log.display());
        fs::write(dir.join("text"), text).unwrap();
        // Copied by another process: if this one had the program open for writing, a test
        // forking at that moment would make it "text file busy".
        let copied = Command::new("install")
            .args(["-m", "755"])
            .args([&dir.join("text"), &program])
            .status();
        assert!(copied.unwrap().success());
        let config = Config {
            program: Some(program),
            linger: Duration::from_millis(200),
            retry: Duration::from_secs(60),
            startup: Duration::from_secs(60),
        };
        (config, log, dir)
    }

    fn supervisor(config: Config) -> (Supervisor, Receiver<Msg>) {
        let (tx, rx) = channel();
        let s = Supervisor {
            config,
            hub: Arc::default(),
            tx,
            enabled: true,
            sessions: 0,
            child: None,
            stop_at: None,
            retry_at: None,
            unsupported: false,
            challenges: Vec::new(),
            sample: None,
        };
        (s, rx)
    }

    /// Runs the loop until `done`, as `run` does.
    fn pump(s: &mut Supervisor, rx: &Receiver<Msg>, done: impl Fn(&Supervisor) -> bool) {
        let limit = Instant::now() + Duration::from_secs(5);
        while !done(s) {
            assert!(Instant::now() < limit, "timed out");
            if let Ok(m) = rx.recv_timeout(Duration::from_millis(10)) {
                s.handle(m);
            }
            s.check_deadlines();
        }
    }

    fn starts(log: &std::path::Path) -> usize {
        fs::read_to_string(log).unwrap_or_default().lines().count()
    }

    #[test]
    fn one_overlay_serves_all_sessions_and_stops_after_the_last() {
        let (config, log, _dir) = fixture("overlay-life", "exec sleep 30");
        let (mut s, rx) = supervisor(config);
        s.handle(Msg::Sessions(1));
        s.handle(Msg::Sessions(2));
        s.handle(Msg::Sessions(1));
        assert!(s.child.is_some() && s.stop_at.is_none());
        s.handle(Msg::Sessions(0));
        let asked = Instant::now();
        pump(&mut s, &rx, |s| s.child.is_none());
        assert!(asked.elapsed() >= Duration::from_millis(190));
        assert_eq!(s.deadline(), None, "idle again");
        assert_eq!(starts(&log), 1);
    }

    #[test]
    fn a_session_during_shutdown_gets_a_new_overlay_only_after_the_old_one_ended() {
        let (config, log, _dir) = fixture("overlay-race", "exec sleep 30");
        let (mut s, rx) = supervisor(config);
        s.handle(Msg::Sessions(1));
        let first = s.child.as_ref().unwrap().group;
        pump(&mut s, &rx, |_| starts(&log) == 1);
        s.stop_child();
        s.handle(Msg::Sessions(2));
        assert_eq!(s.child.as_ref().unwrap().group, first);
        pump(&mut s, &rx, |s| {
            s.child.as_ref().is_some_and(|c| c.group != first)
        });
        pump(&mut s, &rx, |_| starts(&log) == 2);
        s.stop_child();
        s.sessions = 0;
        pump(&mut s, &rx, |s| s.child.is_none());
    }

    #[test]
    fn a_sample_challenge_goes_away_by_itself() {
        let (config, _log, _dir) = fixture("overlay-sample", "exec sleep 30");
        let (mut s, rx) = supervisor(config);
        let challenge = |id| Challenge {
            id,
            title: "Under par".into(),
            description: String::new(),
            badge_url: String::new(),
        };
        s.handle(Msg::Challenges(vec![challenge(1)]));
        s.handle(Msg::PreviewChallenge(challenge(2)));
        assert!(s.child.is_some());
        assert_eq!(s.shown_challenges(), [&challenge(1), &challenge(2)]);
        s.sample.as_mut().unwrap().1 = Instant::now() + Duration::from_millis(20);
        pump(&mut s, &rx, |s| s.sample.is_none());
        assert_eq!(s.shown_challenges(), [&challenge(1)]);
        s.stop_child();
        pump(&mut s, &rx, |s| s.child.is_none());
    }

    #[test]
    fn a_crashing_overlay_is_not_restarted_in_a_loop() {
        let (config, log, _dir) = fixture("overlay-crash", "exit 1");
        let (mut s, rx) = supervisor(config);
        s.handle(Msg::Sessions(1));
        pump(&mut s, &rx, |s| s.child.is_none());
        s.ensure_child();
        s.handle(Msg::Sessions(2));
        assert!(s.child.is_none());
        assert_eq!(starts(&log), 1);
    }

    #[test]
    fn status_three_means_unsupported_until_the_next_session() {
        let (config, log, _dir) = fixture("overlay-status3", "exit 3");
        let (mut s, rx) = supervisor(config);
        s.handle(Msg::Sessions(1));
        pump(&mut s, &rx, |s| s.child.is_none());
        assert!(s.unsupported);
        s.ensure_child();
        assert!(s.child.is_none());
        s.handle(Msg::Sessions(0));
        s.handle(Msg::Sessions(1));
        pump(&mut s, &rx, |s| s.child.is_none());
        assert_eq!(starts(&log), 2);
    }

    #[test]
    fn nothing_starts_while_disabled_and_disabling_stops_it() {
        let (config, log, _dir) = fixture("overlay-off", "exec sleep 30");
        let (mut s, rx) = supervisor(config);
        s.handle(Msg::Enabled(false));
        s.handle(Msg::Sessions(1));
        assert!(s.child.is_none());
        s.handle(Msg::Enabled(true));
        assert!(s.child.is_some());
        s.handle(Msg::Enabled(false));
        pump(&mut s, &rx, |s| s.child.is_none());
        assert!(starts(&log) <= 1);
    }
}
