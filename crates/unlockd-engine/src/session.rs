//! One connected port: reads its frames, runs `rc_client` and reports what happens.

use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use unlockd_types::SessionState;

use crate::port::{PortFile, Snapshot};
use crate::rc::{Client, Failure, Output, Request, Response};
use crate::{Credentials, EngineEvent, PortInfo, SessionInfo, Shared};

pub enum Msg {
    Http(u64, Response),
    /// `Shared::credentials` changed.
    Credentials,
    Stop,
}

const UPDATE_INTERVAL: Duration = Duration::from_secs(1);
/// A set may turn a challenge on and off many times a second.
const CHALLENGE_INTERVAL: Duration = Duration::from_millis(100);
/// How often a session with nothing to do checks that its port still exists.
const QUIET_WAIT: Duration = Duration::from_millis(250);
const ACTIVE_WAIT: Duration = Duration::from_millis(100);
const MAX_RETRY: Duration = Duration::from_secs(120);
/// How long an active port may publish nothing before the player is told.
const SILENCE: Duration = Duration::from_secs(5);
const SILENT: &str = "No frames from the game for several seconds. It may be paused";
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);

enum Phase {
    /// Nothing to do until the credentials change.
    Parked,
    Loading,
    Active,
    Retry(Instant),
}

pub struct Session {
    shared: Arc<Shared>,
    port: PortFile,
    path: PathBuf,
    inbox: Receiver<Msg>,
    http: Sender<Request>,

    info: SessionInfo,
    sent: SessionInfo,
    sent_at: Option<Instant>,

    phase: Phase,
    client: Option<Client>,
    credentials: Option<Credentials>,
    failures: u32,
    stopping: bool,

    /// Buffer the next frame is copied into; swapped with the client's when it is good.
    spare: Snapshot,
    last_seen: u32,
    last_reset: u32,
    /// A frame with data has arrived since attaching. Until then, empty slots are normal.
    synced: bool,
    /// The last evaluated frame directly precedes the next one. rcheevos compares each frame
    /// with the one before, so after a gap that comparison means nothing.
    settled: bool,
    /// The last look found no new frame.
    quiet: bool,
    last_frame: Instant,
    /// The message that [`SILENT`] took the place of.
    before_silence: Option<String>,
}

impl Session {
    pub fn new(
        shared: Arc<Shared>,
        id: String,
        path: PathBuf,
        port: PortFile,
        inbox: Receiver<Msg>,
        replies: Sender<Msg>,
    ) -> Session {
        let (http, requests) = channel::<Request>();
        let client = Arc::clone(&shared.http);
        // Network calls live here so a slow server never delays a frame. One thread keeps
        // unlocks in order; it ends when the session drops its sender.
        std::thread::spawn(move || {
            for request in requests {
                let id = request.id;
                if replies.send(Msg::Http(id, client.send(request))).is_err() {
                    break;
                }
            }
        });

        let h = &port.header;
        let info = SessionInfo {
            port: PortInfo {
                session_id: id,
                port_id: h.port_id.clone(),
                port_name: h.port_name.clone(),
                port_version: h.port_version.clone(),
                console_id: h.console_id,
                rom_hash: h.rom_hash.clone(),
            },
            hash: h.rom_hash.clone(),
            state: SessionState::Identifying,
            message: None,
            ra: None,
            frames: 0,
            dropped_frames: 0,
            unlocked: 0,
            total: 0,
            challenges: Vec::new(),
            started_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |d| d.as_millis() as i64),
        };
        Session {
            spare: port.new_snapshot(),
            shared,
            port,
            path,
            inbox,
            http,
            sent: info.clone(),
            info,
            sent_at: None,
            phase: Phase::Parked,
            client: None,
            credentials: None,
            failures: 0,
            stopping: false,
            last_seen: 0,
            last_reset: 0,
            synced: false,
            settled: false,
            quiet: true,
            last_frame: Instant::now(),
            before_silence: None,
        }
    }

    pub fn info(&self) -> &SessionInfo {
        &self.info
    }

    pub fn run(mut self) {
        self.emit(EngineEvent::SessionStarted(self.info.clone()));
        // A daemon that crashed may have left the port copying frames for nobody.
        let _ = self.port.set_attached(false);
        self.begin();
        loop {
            let ended = self.tick().unwrap_or_else(|_| {
                self.info.message = Some("The port's shared memory is damaged".into());
                true
            });
            self.process_output();
            self.flush();
            if ended || self.stopping {
                break;
            }
            self.wait();
        }
        self.finish();
    }

    fn emit(&self, event: EngineEvent) {
        let _ = self.shared.events.send(event);
    }

    fn set_state(&mut self, state: SessionState, message: Option<String>) {
        self.info.state = state;
        self.info.message = message;
        self.shared.publish(&self.info);
        // Now rather than on the next turn of the loop, which may unlock something first.
        self.flush();
    }

    /// Reports what changed. Counters that move on every frame wait their turn; anything a
    /// client shows as an event goes out at once.
    fn flush(&mut self) {
        let (now, sent) = (&self.info, &self.sent);
        let urgent = now.state != sent.state
            || now.ra != sent.ra
            || (now.unlocked, now.total) != (sent.unlocked, sent.total);
        let interval = if now.challenges == sent.challenges {
            UPDATE_INTERVAL
        } else {
            CHALLENGE_INTERVAL
        };
        let due = self.sent_at.is_none_or(|t| t.elapsed() >= interval);
        if (urgent || due) && now != sent {
            self.sent = self.info.clone();
            self.sent_at = Some(Instant::now());
            self.shared.publish(&self.info);
            self.emit(EngineEvent::SessionUpdated(self.info.clone()));
        }
    }

    // ---- account and game ----

    /// (Re)starts from the login. The set is downloaded again every time.
    fn begin(&mut self) {
        self.release();
        self.info.ra = None;
        (self.info.unlocked, self.info.total) = (0, 0);
        self.phase = Phase::Parked;
        self.credentials = self.shared.credentials.lock().unwrap().clone();

        if self.info.hash.is_none() {
            self.info.hash = (self.shared.resolve_rom)(&self.info.port);
        }
        let Some(credentials) = &self.credentials else {
            return self.set_state(SessionState::NotLoggedIn, None);
        };
        if self.info.hash.is_none() {
            let message = "The port did not say which game it runs".to_owned();
            return self.set_state(SessionState::NoSet, Some(message));
        }
        let mut client = Client::new(&self.shared.http.host, self.port.new_snapshot());
        client.login(credentials);
        self.client = Some(client);
        self.phase = Phase::Loading;
        self.set_state(SessionState::Loading, None);
    }

    /// Drops the client and lets the port stop copying.
    fn release(&mut self) {
        self.info.challenges.clear();
        if self.client.take().is_some() {
            let _ = self.port.set_attached(false);
            // Its unlocks belong to an account that is no longer connected.
            self.shared.set_undelivered(&self.info.port.session_id, 0);
        }
    }

    fn fail(&mut self, failure: Failure, message: String) {
        self.release();
        self.phase = Phase::Parked;
        match failure {
            Failure::Auth => self.set_state(SessionState::NotLoggedIn, Some(message)),
            Failure::NotFound => self.set_state(SessionState::NoSet, None),
            Failure::WrongConsole => self.set_state(SessionState::NoSet, Some(message)),
            Failure::Network | Failure::Server => {
                let delay = Duration::from_secs(1 << self.failures.min(7)).min(MAX_RETRY);
                self.failures += 1;
                self.phase = Phase::Retry(Instant::now() + delay);
                self.set_state(SessionState::Error, Some(message));
            }
        }
    }

    fn activate(&mut self) {
        let Some(client) = &self.client else { return };
        let summary = client.summary();
        self.info.ra = client.game();
        self.info.total = summary.total;
        self.info.unlocked = summary.unlocked;
        self.failures = 0;
        if summary.total == 0 {
            self.release();
            self.phase = Phase::Parked;
            return self.set_state(SessionState::NoSet, None);
        }
        let ready = self.port.set_attached(true).and_then(|()| {
            self.last_reset = self.port.control()?.reset_count;
            self.last_seen = self.port.frame()?;
            Ok(())
        });
        if ready.is_err() {
            // The next tick hits the same error and ends the session.
            return;
        }
        self.synced = false;
        self.settled = false;
        self.last_frame = Instant::now();
        self.phase = Phase::Active;
        let message = (summary.unsupported > 0).then(|| {
            format!(
                "{} achievements need memory this port does not publish",
                summary.unsupported
            )
        });
        self.set_state(SessionState::Active, message);
    }

    fn process_output(&mut self) {
        while let Some(client) = &mut self.client {
            let output = client.take();
            if output.is_empty() {
                return;
            }
            for item in output {
                match item {
                    Output::Request(r) => {
                        let _ = self.http.send(r);
                    }
                    Output::LoggedIn(Ok(())) => {
                        if let (Some(client), Some(hash)) = (&mut self.client, &self.info.hash) {
                            client.load(hash, self.info.port.console_id);
                        }
                    }
                    Output::Loaded(Ok(())) => self.activate(),
                    Output::LoggedIn(Err((failure, message)))
                    | Output::Loaded(Err((failure, message))) => {
                        self.fail(failure, message);
                        break;
                    }
                    Output::Unlocked(achievement) => {
                        if let Some(client) = &self.client {
                            self.info.unlocked = client.summary().unlocked;
                        }
                        self.count_undelivered();
                        self.emit(EngineEvent::Unlocked {
                            session_id: self.info.port.session_id.clone(),
                            achievement,
                        });
                    }
                    Output::ChallengeShown(challenge) => {
                        let shown = &mut self.info.challenges;
                        if shown.iter().all(|c| c.id != challenge.id) {
                            shown.push(challenge);
                        }
                    }
                    Output::ChallengeHidden(id) => self.info.challenges.retain(|c| c.id != id),
                    Output::Completed => self.completed(),
                    Output::Notice(message) => self.info.message = Some(message),
                    Output::Refused(message) => {
                        self.info.message = Some(format!("An unlock was refused: {message}"));
                    }
                }
            }
        }
    }

    /// Publishes how many unlocks are left to deliver.
    fn count_undelivered(&self) -> u32 {
        let count = self.client.as_ref().map_or(0, Client::undelivered);
        self.shared
            .set_undelivered(&self.info.port.session_id, count);
        count
    }

    fn completed(&self) {
        if let Some(ra) = self.info.ra.clone() {
            self.emit(EngineEvent::GameCompleted {
                session_id: self.info.port.session_id.clone(),
                ra,
            });
        }
    }

    // ---- frames ----

    /// Returns `true` once the port is gone and its last frames have been evaluated.
    fn tick(&mut self) -> io::Result<bool> {
        // Checked before reading frames: whatever the port published before it ended is
        // then already visible.
        let ended = self.port.control()?.closed || (self.quiet && !self.port.alive());
        let progressed = match self.phase {
            Phase::Active => {
                let evaluated = self.info.frames;
                let progressed = self.run_frames()?;
                self.watch_silence(self.info.frames != evaluated);
                progressed
            }
            Phase::Retry(at) if Instant::now() >= at => {
                self.begin();
                false
            }
            _ => false,
        };
        self.quiet = !progressed;
        if self.quiet
            && let Some(client) = &mut self.client
        {
            client.idle();
        }
        Ok(ended)
    }

    /// Tells the player when an active port stops publishing, and takes it back when it goes on.
    fn watch_silence(&mut self, evaluated: bool) {
        let silent = self.info.message.as_deref() == Some(SILENT);
        if evaluated {
            self.last_frame = Instant::now();
            if silent {
                self.info.message = self.before_silence.take();
            }
        } else if !silent && self.last_frame.elapsed() >= SILENCE {
            self.before_silence = self.info.message.replace(SILENT.into());
        }
    }

    fn run_frames(&mut self) -> io::Result<bool> {
        let Some(client) = &mut self.client else {
            return Ok(false);
        };
        // The counter must be read before the reset count. The port bumps the latter first,
        // so an unchanged count proves that every frame up to `newest` predates any reset.
        let newest = self.port.frame()?;
        let reset_count = self.port.control()?.reset_count;
        if reset_count != self.last_reset {
            self.last_reset = reset_count;
            self.settled = false;
            // Frames up to here may be from before the reset, and comparing them with later
            // ones could unlock something by accident. Losing one is harmless: after a
            // reset the first evaluated frame can never unlock anything.
            self.last_seen = self.port.frame()?;
            return Ok(true);
        }

        let behind = newest.wrapping_sub(self.last_seen);
        if behind == 0 {
            return Ok(false);
        }
        if behind > u32::MAX / 2 {
            // The counter went backwards. Only a broken port does that; start over from it.
            self.last_seen = newest;
            self.settled = false;
            return Ok(true);
        }
        let lost = behind.saturating_sub(self.port.slot_count());
        self.last_seen = self.last_seen.wrapping_add(lost);
        if lost > 0 {
            self.settled = false;
        }
        if self.synced {
            self.info.dropped_frames += u64::from(lost);
        }
        while self.last_seen != newest {
            self.last_seen = self.last_seen.wrapping_add(1);
            if self.port.read_frame(self.last_seen, &mut self.spare)? {
                client.swap_memory(&mut self.spare);
                if self.settled {
                    client.frame();
                } else {
                    // Drops the hits collected before the gap and lets rcheevos take in this
                    // frame, then drops the ones it got by comparing it with older memory.
                    client.reset();
                    client.frame();
                    client.reset();
                    self.settled = true;
                }
                self.info.frames += 1;
                self.synced = true;
            } else {
                self.settled = false;
                if self.synced {
                    self.info.dropped_frames += 1;
                }
            }
        }
        Ok(true)
    }

    // ---- waiting ----

    fn wait(&mut self) {
        let timeout = match self.phase {
            Phase::Active => {
                let timeout = if self.quiet { QUIET_WAIT } else { ACTIVE_WAIT };
                self.port.wait(self.last_seen, timeout);
                Duration::ZERO
            }
            Phase::Retry(at) => at.saturating_duration_since(Instant::now()).min(QUIET_WAIT),
            _ => QUIET_WAIT,
        };
        if let Ok(msg) = self.inbox.recv_timeout(timeout) {
            self.handle(msg);
        }
        while let Ok(msg) = self.inbox.try_recv() {
            self.handle(msg);
        }
    }

    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Http(id, response) => {
                if let Some(client) = &mut self.client {
                    client.respond(id, &response);
                    self.process_output();
                    self.count_undelivered();
                }
            }
            Msg::Credentials => {
                let unchanged = self.credentials == *self.shared.credentials.lock().unwrap();
                if !(unchanged && matches!(self.phase, Phase::Loading | Phase::Active)) {
                    self.failures = 0;
                    self.begin();
                }
            }
            Msg::Stop => self.stopping = true,
        }
    }

    // ---- end ----

    fn finish(mut self) {
        let _ = self.port.set_attached(false);
        if !self.stopping {
            let _ = std::fs::remove_file(&self.path);
        }
        self.info.challenges.clear();
        self.shared.retire(&self.info.port.session_id);
        self.emit(EngineEvent::SessionEnded(self.info.clone()));
        let lost = self.deliver_unlocks();
        self.shared.forget(&self.info.port.session_id, lost);
    }

    /// Closing the game right after an unlock must not lose it: keeps going until the server
    /// confirms every one. Shutting down only waits for requests already on their way.
    /// Returns how many were left when it could not wait any longer.
    fn deliver_unlocks(&mut self) -> u32 {
        let mut deadline = self.stopping.then(|| Instant::now() + SHUTDOWN_GRACE);
        while let Some(client) = &mut self.client {
            client.idle();
            for item in client.take() {
                if let Output::Request(r) = item {
                    let _ = self.http.send(r);
                }
            }
            let waiting = match deadline {
                Some(d) => Instant::now() < d && client.awards_in_flight(),
                None => client.undelivered() > 0,
            };
            if !waiting {
                // Raises the completion event, which rcheevos holds back until the next frame.
                client.reset();
                if client.take().iter().any(|o| matches!(o, Output::Completed)) {
                    self.completed();
                }
                return self.count_undelivered();
            }
            match self.inbox.recv_timeout(QUIET_WAIT) {
                Ok(Msg::Http(id, response)) => {
                    client.respond(id, &response);
                    self.count_undelivered();
                }
                Ok(Msg::Stop) => deadline = Some(Instant::now() + SHUTDOWN_GRACE),
                // The unlock belongs to an account that is no longer connected.
                Ok(Msg::Credentials)
                    if self.credentials != *self.shared.credentials.lock().unwrap() =>
                {
                    return 0;
                }
                Ok(Msg::Credentials) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return self.count_undelivered(),
            }
        }
        0
    }
}
