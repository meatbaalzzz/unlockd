//! What happens while ports are connected, and when the daemon stops.

use std::fs;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, sync_channel};
use std::time::{Duration, Instant};

use serde_json::json;
use unlockd_engine::{EngineEvent, SessionInfo};
use unlockd_types::{Achievement, ServerState, SessionState, Source, Toast, ToastKind};

use super::{App, LiveSession, State, UPDATE_INTERVAL, now_ms};
use crate::library::{PortKey, StoredGame};
use crate::process::{contain, lock, spawn_thread};
use crate::{consoles, log, text};

impl App {
    pub(super) fn run_events(&self, rx: &Receiver<EngineEvent>) {
        loop {
            let due = lock(&self.state)
                .sessions
                .values()
                .filter(|s| s.dirty)
                .map(|s| s.emitted + UPDATE_INTERVAL)
                .min();
            let event = match due {
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                Some(at) => rx.recv_timeout(at.saturating_duration_since(Instant::now())),
            };
            match event {
                Ok(e) => {
                    // One odd event must not end the session of every other game.
                    contain(|| self.engine_event(e));
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.emit_updates();
        }
    }

    fn emit_updates(&self) {
        let mut st = lock(&self.state);
        let now = Instant::now();
        let mut due = Vec::new();
        for (id, s) in &mut st.sessions {
            if s.dirty && now >= s.emitted + UPDATE_INTERVAL {
                s.dirty = false;
                s.emitted = now;
                due.push(id.clone());
            }
        }
        for s in due.iter().filter_map(|id| st.sessions.get(id)) {
            self.hub.emit("session.updated", &st.session(s));
        }
    }

    fn engine_event(&self, event: EngineEvent) {
        match event {
            EngineEvent::SessionStarted(info) => self.session_started(info),
            EngineEvent::SessionUpdated(info) => self.session_updated(info),
            EngineEvent::SessionEnded(info) => {
                let mut st = lock(&self.state);
                if let Some(s) = st.sessions.get_mut(&info.port.session_id) {
                    s.info = info.clone();
                }
                self.end_session(&mut st, &info.port.session_id);
            }
            EngineEvent::Unlocked {
                session_id,
                achievement,
            } => self.unlocked(&session_id, &achievement),
            EngineEvent::GameCompleted { ra, .. } => {
                let language = lock(&self.state).settings.language;
                self.overlay.toast(text::mastery(language, &ra));
            }
            EngineEvent::Server(server) => {
                let mut st = lock(&self.state);
                if st.server == server {
                    return;
                }
                st.server = server;
                self.hub.emit("server.changed", &server);
                drop(st);
                if server == ServerState::Online {
                    self.check_roms();
                }
            }
        }
    }

    fn session_started(&self, info: SessionInfo) {
        let mut st = lock(&self.state);
        let port = &info.port;
        let hash = info.hash.as_deref().or(port.rom_hash.as_deref());
        let found = st.match_port(
            &port.session_id,
            &PortKey {
                port_id: &port.port_id,
                port_name: &port.port_name,
                console_id: port.console_id,
                hash,
            },
        );
        let game_id = match found {
            Some(g) => g.id.clone(),
            None => {
                let name = [&port.port_name, &port.port_id]
                    .into_iter()
                    .find(|n| !n.trim().is_empty())
                    .map_or("Unknown port", |n| n.trim());
                let game = StoredGame::new(name.into(), Source::Manual);
                let id = game.id.clone();
                st.library.games.push(game);
                id
            }
        };
        if let Some(g) = st.library.get_mut(&game_id) {
            if !port.port_id.is_empty() {
                g.port_id = Some(port.port_id.clone());
            }
            if g.console.is_none() {
                g.console = consoles::by_id(port.console_id);
            }
            g.last_played = Some(now_ms());
        }
        let session_id = port.session_id.clone();
        let now = Instant::now();
        st.sessions.insert(
            session_id.clone(),
            LiveSession {
                info: info.clone(),
                game_id,
                started: now,
                emitted: now,
                dirty: false,
                announced: false,
            },
        );
        self.overlay.sessions(st.sessions.len());
        if let Some(s) = st.sessions.get(&session_id) {
            self.hub.emit("session.started", &st.session(s));
        }
        self.library_changed(&st);
        drop(st);
        self.session_updated(info);
    }

    fn session_updated(&self, info: SessionInfo) {
        let mut st = lock(&self.state);
        let language = st.settings.language;
        let id = info.port.session_id.clone();
        let Some(s) = st.sessions.get_mut(&id) else {
            return;
        };
        if s.info != info {
            s.dirty = true;
        }
        let challenges = s.info.challenges != info.challenges;
        s.info = info;
        if challenges {
            self.show_challenges(&st);
        }
        let Some(s) = st.sessions.get_mut(&id) else {
            return;
        };
        let Some(ra) = s.info.ra.clone() else { return };
        if s.info.state == SessionState::Active && !s.announced {
            s.announced = true;
            let toast = text::connected(language, &ra, s.info.unlocked, s.info.total);
            self.overlay.toast(toast);
        }
        let game_id = s.game_id.clone();
        self.learn_ra(&mut st, &game_id, &ra);
    }

    fn end_session(&self, st: &mut State, session_id: &str) {
        let Some(s) = st.sessions.remove(session_id) else {
            return;
        };
        if let Some(g) = st.library.get_mut(&s.game_id) {
            let seconds = s.started.elapsed().as_secs();
            g.play_time = g.play_time.saturating_add(seconds);
            g.last_played = Some(now_ms());
        }
        st.last_session.insert(s.game_id.clone(), Instant::now());
        st.ended.insert(session_id.into(), s.game_id.clone());
        self.hub.emit("session.ended", &st.session(&s));
        self.library_changed(st);
        self.overlay.sessions(st.sessions.len());
        self.show_challenges(st);
    }

    /// The ones of every open game, though there is hardly ever more than one.
    fn show_challenges(&self, st: &State) {
        let all = st.sessions.values().flat_map(|s| &s.info.challenges);
        self.overlay.challenges(all.cloned().collect());
    }

    fn unlocked(&self, session_id: &str, achievement: &Achievement) {
        let game = {
            let mut st = lock(&self.state);
            st.last_unlock = Some(Instant::now());
            let mut ra = None;
            if let Some(s) = st.sessions.get_mut(session_id) {
                // "Connected" after an achievement would be old news.
                s.announced = true;
                ra = s.info.ra.as_ref().map(|ra| ra.game_id);
            }
            // Before anybody hears of it and asks.
            lock(&self.unsettled).push((ra, achievement.id));
            let game = st
                .sessions
                .get(session_id)
                .map(|s| &s.game_id)
                .or_else(|| st.ended.get(session_id))
                .and_then(|id| st.library.get(id))
                .map(|g| st.view(g));
            self.hub.emit(
                "achievement.unlocked",
                &json!({"session_id": session_id, "achievement": achievement, "game": game}),
            );
            game
        };
        self.overlay.toast(Toast {
            kind: ToastKind::Achievement,
            title: achievement.title.clone(),
            description: achievement.description.clone(),
            points: Some(achievement.points),
            badge_url: Some(achievement.badge_url.clone()),
            game: game.map(|g| g.ra.map_or(g.name, |ra| ra.title)),
        });
        self.update_account(|a| {
            a.softcore_points = a.softcore_points.saturating_add(achievement.points);
        });
    }

    /// Leaves everything saved. Games keep running.
    pub(super) fn stop(&self, events_done: &Receiver<()>) {
        let engine = lock(&self.engine).take();
        if let Some(mut engine) = engine {
            // Bounded, because the engine or a request using it may be waiting for the network.
            const LIMIT: Duration = Duration::from_secs(5);
            let give_up = Instant::now() + LIMIT;
            let pending = engine.pending_unlocks();
            let (tx, rx) = sync_channel(1);
            let _ = spawn_thread("engine-stop", move || {
                while Instant::now() < give_up {
                    match Arc::try_unwrap(engine) {
                        Ok(mut e) => {
                            let _ = tx.send(e.stop());
                            return;
                        }
                        Err(shared) => engine = shared,
                    }
                    std::thread::sleep(Duration::from_millis(20));
                }
            });
            let lost = rx.recv_timeout(LIMIT).unwrap_or(pending);
            // The last events arrive before the engine is gone.
            let _ = events_done.recv_timeout(Duration::from_secs(1));
            if lost > 0 {
                log!("warning: unlocks lost because they could not be delivered: {lost}");
            }
        }
        let mut st = lock(&self.state);
        let open: Vec<String> = st.sessions.keys().cloned().collect();
        for id in open {
            self.end_session(&mut st, &id);
        }
        drop(st);
        self.overlay.stop();
        self.duck.stop();
        self.hub.close();
        let _ = fs::remove_file(self.paths.socket());
    }
}
