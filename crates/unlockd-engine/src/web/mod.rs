//! The web API, read with the player's own key.
//!
//! Requests go out one at a time and a little apart, whoever asks. Answers are kept for
//! minutes and in memory only. None of this touches the connection sessions play over.

mod ask;
mod wire;

use std::any::Any;
use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use ureq::Agent;
use zeroize::Zeroizing;

use crate::EngineError;
use crate::http::{DEFAULT_HOST, UNEXPECTED, connect, describe, receive};
use wire::{Read, Wire};

/// Whether to read and show what other people do: their unlocks, comments and avatars. Off until
/// RetroAchievements agrees to it. Nothing else decides on this.
const COMMUNITY: bool = false;

const MEDIA_HOST: &str = "https://media.retroachievements.org";
/// Rest between the end of a request and the next one.
const GAP: Duration = Duration::from_millis(200);
const REQUEST_LIMIT: Duration = Duration::from_secs(30);
/// The longest anybody is kept waiting because the server asked for a pause.
const LONGEST_PAUSE: Duration = Duration::from_secs(10);
/// How long a pause is respected, whatever the server says.
const LONGEST_REST: Duration = Duration::from_secs(300);
const MAX_ANSWERS: usize = 256;

const LATE: &str = "The server took too long to answer";
const GONE: &str = "The account or its web API key changed meanwhile";
const BUSY: &str = "RetroAchievements asks for a pause. Try again in a few minutes";

/// The player's web API key. It is a secret: it never prints, and it is erased when dropped.
#[derive(Clone, PartialEq, Eq)]
pub struct WebKey(Zeroizing<String>);

impl WebKey {
    /// `None` if this cannot be a key.
    pub fn new(text: Zeroizing<String>) -> Option<WebKey> {
        let key = text.trim();
        let plain = key.bytes().all(|b| b.is_ascii_graphic());
        (plain && (1..=128).contains(&key.len())).then(|| WebKey(Zeroizing::new(key.to_owned())))
    }
}

impl fmt::Debug for WebKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("<redacted>")
    }
}

impl Serialize for WebKey {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for WebKey {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        String::deserialize(d).map(|s| WebKey(Zeroizing::new(s)))
    }
}

/// Whose data to read, and with which key. Made by [`Web::access`].
#[derive(Debug, Clone)]
pub struct Access {
    username: String,
    key: WebKey,
    /// No request leaves with it after the next [`Web::forget`].
    round: u64,
}

impl Access {
    pub fn username(&self) -> &str {
        &self.username
    }
}

struct Lane {
    busy: bool,
    ready_at: Instant,
}

struct Kept {
    at: Instant,
    lasts: Duration,
    value: Arc<dyn Any + Send + Sync>,
}

#[derive(Default)]
struct Cache {
    /// Goes up when something is forgotten, so that an answer asked for before is not kept.
    epoch: u64,
    /// Goes up when everything is.
    round: u64,
    answers: HashMap<String, Kept>,
}

pub struct Web {
    agent: Agent,
    host: String,
    lane: Mutex<Lane>,
    freed: Condvar,
    cache: Mutex<Cache>,
}

/// The right to send requests. Others wait until it is dropped.
struct Turn<'a>(&'a Web);

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        self.0.lane.lock().unwrap().busy = false;
        self.0.freed.notify_one();
    }
}

impl Turn<'_> {
    fn wait(&self, until: Instant) -> Result<(), EngineError> {
        let ready_at = self.0.lane.lock().unwrap().ready_at;
        let pause = ready_at.saturating_duration_since(Instant::now());
        if pause > LONGEST_PAUSE {
            return Err(EngineError::Network(BUSY.into()));
        }
        if ready_at >= until {
            return Err(EngineError::Network(LATE.into()));
        }
        std::thread::sleep(pause);
        Ok(())
    }

    fn rest(&self, pause: Duration) {
        self.0.lane.lock().unwrap().ready_at = Instant::now() + pause;
    }
}

impl Web {
    /// `None` as host means the official one.
    pub fn new(host: Option<&str>, user_agent: &str) -> Result<Web, EngineError> {
        let (host, agent) = connect(host, user_agent)?;
        Ok(Web {
            agent,
            host,
            lane: Mutex::new(Lane {
                busy: false,
                ready_at: Instant::now(),
            }),
            freed: Condvar::new(),
            cache: Mutex::default(),
        })
    }

    /// Everything asked through the result has to be answered within `limit`. `fresh` skips
    /// what is remembered.
    pub fn ask(&self, access: Access, fresh: bool, limit: Duration) -> Ask<'_> {
        let now = Instant::now();
        Ask {
            web: self,
            access,
            since: fresh.then_some(now),
            until: now + limit,
        }
    }

    /// Take it while the login it comes from is still the one in use.
    pub fn access(&self, username: String, key: WebKey) -> Access {
        Access {
            username,
            key,
            round: self.cache.lock().unwrap().round,
        }
    }

    /// Forgets every answer, and whoever is still asking stops: the account or its key is gone.
    pub fn forget(&self) {
        self.cache.lock().unwrap().round += 1;
        self.forget_if(|_| true);
    }

    /// Forgets what an unlock changes. `game` is `None` if nobody knows which one it was in.
    pub fn forget_unlock(&self, game: Option<u32>, achievement: u32) {
        let game = game.map(|id| format!("&g={id}&"));
        let achievement = format!("&a={achievement}&");
        self.forget_if(|question| {
            let (call, query) = question.split_once('?').unwrap_or((question, ""));
            match call {
                "GetUserProfile" | "GetUserSummary" | "GetUserCompletionProgress" => true,
                "GetAchievementsEarnedBetween" => true,
                "GetGameInfoAndUserProgress" => game.as_ref().is_none_or(|g| query.contains(g)),
                "GetAchievementUnlocks" => query.contains(&achievement),
                _ => false,
            }
        });
    }

    /// An error where other people's activity is off limits. A server on this machine, the only
    /// kind reached without encryption, is a simulated one and its people are invented.
    pub fn community(&self) -> Result<(), EngineError> {
        if COMMUNITY || self.host.starts_with("http://") {
            return Ok(());
        }
        Err(EngineError::Unsupported(
            "other players' activity is turned off".into(),
        ))
    }

    fn forget_if(&self, stale: impl Fn(&str) -> bool) {
        let mut cache = self.cache.lock().unwrap();
        cache.epoch += 1;
        cache.answers.retain(|question, _| !stale(question));
    }

    fn turn(&self, until: Instant) -> Result<Turn<'_>, EngineError> {
        let mut lane = self.lane.lock().unwrap();
        while lane.busy {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(EngineError::Network(LATE.into()));
            }
            lane = self.freed.wait_timeout(lane, left).unwrap().0;
        }
        lane.busy = true;
        Ok(Turn(self))
    }

    fn keep(&self, epoch: u64, question: String, kept: Kept) {
        let mut cache = self.cache.lock().unwrap();
        if cache.epoch != epoch {
            return;
        }
        cache.answers.retain(|_, k| k.at.elapsed() < k.lasts);
        if cache.answers.len() >= MAX_ANSWERS {
            let oldest = cache.answers.iter().min_by_key(|(_, k)| k.at);
            if let Some(question) = oldest.map(|(q, _)| q.clone()) {
                cache.answers.remove(&question);
            }
        }
        cache.answers.insert(question, kept);
    }

    /// Badges and avatars live on another host, which a test server does not have.
    fn picture(&self, path: &str) -> String {
        let host = if self.host == DEFAULT_HOST {
            MEDIA_HOST
        } else {
            &self.host
        };
        format!("{host}/{}", path.trim_start_matches('/'))
    }
}

/// One question of a client, which may take several requests. The methods are in `ask`.
pub struct Ask<'a> {
    web: &'a Web,
    access: Access,
    /// Answers from before do not count.
    since: Option<Instant>,
    until: Instant,
}

impl Ask<'_> {
    fn remembered<T: Any + Send + Sync>(
        &self,
        question: &str,
        since: Option<Instant>,
    ) -> Option<Arc<T>> {
        let cache = self.web.cache.lock().unwrap();
        let kept = cache.answers.get(question)?;
        let good = kept.at.elapsed() < kept.lasts && since.is_none_or(|since| kept.at >= since);
        good.then(|| kept.value.clone())?.downcast().ok()
    }

    /// An answer that is not what was asked for, such as a notice of maintenance. It is not kept.
    fn refuse(&self, call: &str) -> EngineError {
        self.web.forget_if(|question| {
            question
                .strip_prefix(call)
                .is_some_and(|q| q.starts_with('?'))
        });
        EngineError::Network(UNEXPECTED.into())
    }

    /// `since` is when the oldest acceptable answer was asked for. A 404 is `NotFound`.
    fn get<T: Wire + Any + Send + Sync>(
        &self,
        call: &str,
        query: &[(&str, &str)],
        lasts: Duration,
        since: Option<Instant>,
    ) -> Result<Arc<T>, EngineError> {
        // `forget_unlock` looks for "&name=value&" in this.
        let mut question = format!("{call}?&");
        for (name, value) in query {
            question += &format!("{name}={value}&");
        }
        if let Some(value) = self.remembered(&question, since) {
            return Ok(value);
        }
        let turn = self.web.turn(self.until)?;
        // Whoever was before may have asked the same.
        if let Some(value) = self.remembered(&question, since) {
            return Ok(value);
        }
        let epoch = self.web.cache.lock().unwrap().epoch;
        let at = Instant::now();
        let value = Arc::new(self.fetch::<T>(&turn, call, query)?);
        let kept = Kept {
            at,
            lasts,
            value: value.clone(),
        };
        self.web.keep(epoch, question, kept);
        Ok(value)
    }

    fn fetch<T: Wire>(
        &self,
        turn: &Turn,
        call: &str,
        query: &[(&str, &str)],
    ) -> Result<T, EngineError> {
        let network = |text: &str| EngineError::Network(text.into());
        let url = format!("{}/API/API_{call}.php", self.web.host);
        for attempt in 0..3 {
            turn.wait(self.until)?;
            if self.web.cache.lock().unwrap().round != self.access.round {
                return Err(network(GONE));
            }
            let left = self.until.saturating_duration_since(Instant::now());
            let answer = self
                .web
                .agent
                .get(&url)
                .query_pairs(query.iter().copied())
                .query("y", self.access.key.0.as_str())
                .config()
                .timeout_global(Some(left.min(REQUEST_LIMIT)))
                .build()
                .call()
                .and_then(|mut answer| {
                    let pause = answer.headers().get("retry-after");
                    let pause = pause.and_then(|v| v.to_str().ok()?.trim().parse::<u64>().ok());
                    Ok((receive(&mut answer)?, pause))
                });
            turn.rest(GAP);
            // The address holds the key, so not a word of the error itself.
            let (response, pause) = answer.map_err(|e| network(describe(&e)))?;
            let parsed = serde_json::from_slice::<Read<T>>(response.bytes());
            return match (response.status, parsed) {
                (200..=299, Ok(Read(value))) => Ok(value),
                (401 | 403, _) => Err(EngineError::AuthFailed(
                    "RetroAchievements rejected the web API key".into(),
                )),
                (404, Ok(_)) => Err(EngineError::NotFound(
                    "RetroAchievements does not know this".into(),
                )),
                (429, _) => {
                    let pause = pause.map_or(GAP * 10 * (attempt + 1), Duration::from_secs);
                    turn.rest(pause.clamp(GAP, LONGEST_REST));
                    continue;
                }
                _ => Err(network(UNEXPECTED)),
            };
        }
        Err(network(BUSY))
    }
}
