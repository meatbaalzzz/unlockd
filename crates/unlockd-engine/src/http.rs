//! HTTP client and the server state derived from it.

use std::io::{ErrorKind, Read};
use std::sync::Mutex;
use std::sync::mpsc::Sender;
use std::time::Duration;

use unlockd_types::ServerState;
use ureq::{Agent, Body};

use crate::rc::{Request, Response, user_agent_clause, wipe};
use crate::{EngineError, EngineEvent};

pub const DEFAULT_HOST: &str = "https://retroachievements.org";
pub const UNEXPECTED: &str = "The server sent an unexpected answer";
const MAX_BODY: u64 = 32 * 1024 * 1024;

pub struct Http {
    agent: Agent,
    pub host: String,
    server: Mutex<ServerState>,
    events: Sender<EngineEvent>,
}

/// Tokens travel in every request, so plain HTTP is only for a server on this machine.
fn check_host(host: &str) -> Result<(), EngineError> {
    if host.starts_with("https://") {
        return Ok(());
    }
    let authority = host.strip_prefix("http://").unwrap_or("");
    let name = match authority.rsplit_once(':') {
        Some((name, port)) if port.parse::<u16>().is_ok() => name,
        _ => authority,
    };
    if matches!(name, "127.0.0.1" | "localhost" | "[::1]") {
        return Ok(());
    }
    Err(EngineError::Unsupported(
        "the server address must use https".into(),
    ))
}

/// The server's address and the client to reach it with.
pub fn connect(host: Option<&str>, user_agent: &str) -> Result<(String, Agent), EngineError> {
    let host = host.unwrap_or(DEFAULT_HOST).trim_end_matches('/');
    check_host(host)?;
    let secure = host.starts_with("https://");
    let mut config = Agent::config_builder()
        .user_agent(format!("{user_agent} {}", user_agent_clause()))
        .https_only(secure)
        .http_status_as_error(false)
        // A redirected POST would lose its body or hand the token to another host.
        .max_redirects(0)
        .max_redirects_will_error(false)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(30)));
    if !secure {
        config = config.proxy(None);
    }
    Ok((host.to_owned(), config.build().into()))
}

/// Takes in an answer, leaving no copy of it behind.
pub fn receive(answer: &mut ureq::http::Response<Body>) -> Result<Response, ureq::Error> {
    let announced = answer.body().content_length().unwrap_or(0).min(MAX_BODY);
    let mut response = Response::with_capacity(answer.status().as_u16(), announced as usize);
    let mut reader = answer.body_mut().with_config().limit(MAX_BODY).reader();
    let mut piece = [0; 16 * 1024];
    let result = loop {
        match reader.read(&mut piece) {
            Ok(0) => break Ok(response),
            Ok(n) => response.append(&piece[..n]),
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => break Err(e.into()),
        }
    };
    wipe(&mut piece);
    result
}

impl Http {
    pub fn new(
        host: Option<&str>,
        user_agent: &str,
        events: Sender<EngineEvent>,
    ) -> Result<Http, EngineError> {
        let (host, agent) = connect(host, user_agent)?;
        Ok(Http {
            agent,
            host,
            server: Mutex::new(ServerState::Unknown),
            events,
        })
    }

    pub fn send(&self, request: Request) -> Response {
        let response = match self.exchange(&request) {
            // Whatever is not JSON comes from something else than the API, such as a proxy or a
            // maintenance page. Taking it for no answer keeps its text out of everything and
            // makes rcheevos send unlocks again instead of giving them up.
            Ok(response) if response.is_json() => response,
            Ok(_) => Response::new(0, UNEXPECTED.as_bytes()),
            Err(e) => Response::new(0, describe(&e).as_bytes()),
        };
        self.report(match response.status {
            0 | 502..=504 | 520..=525 => ServerState::Offline,
            _ => ServerState::Online,
        });
        response
    }

    fn exchange(&self, request: &Request) -> Result<Response, ureq::Error> {
        let mut answer = self
            .agent
            .post(&request.url)
            .content_type(&request.content_type)
            .send(&request.body)?;
        receive(&mut answer)
    }

    fn report(&self, state: ServerState) {
        let mut current = self.server.lock().unwrap();
        if *current != state {
            *current = state;
            let _ = self.events.send(EngineEvent::Server(state));
        }
    }
}

/// Fixed wording, so nothing from the exchange can leak into messages or logs.
pub fn describe(e: &ureq::Error) -> &'static str {
    match e {
        ureq::Error::Timeout(_) => "The server took too long to answer",
        ureq::Error::HostNotFound => "Could not find the server",
        ureq::Error::Rustls(_) | ureq::Error::Tls(_) => "Could not open a secure connection",
        _ => "Could not reach the server",
    }
}

#[cfg(test)]
mod tests {
    use super::check_host;

    #[test]
    fn plain_http_is_only_for_this_machine() {
        for ok in [
            "https://retroachievements.org",
            "http://127.0.0.1:8099",
            "http://localhost",
            "http://[::1]:80",
        ] {
            assert!(check_host(ok).is_ok(), "{ok}");
        }
        for bad in [
            "http://retroachievements.org",
            "http://127.0.0.1.evil.example",
            "http://127.0.0.1:80@evil.example",
            "retroachievements.org",
            "",
        ] {
            assert!(check_host(bad).is_err(), "{bad}");
        }
    }
}
