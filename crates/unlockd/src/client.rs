//! A small client for the daemon's socket.

use std::collections::VecDeque;
use std::fmt;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;

use serde_json::{Value, json};

use crate::error::ApiError;

#[derive(Debug)]
pub enum ClientError {
    NotRunning,
    Io(io::Error),
    Api(ApiError),
}

impl fmt::Display for ClientError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotRunning => write!(
                f,
                "the Unlockd daemon is not running. Start it with: unlockd &"
            ),
            Self::Io(e) => write!(f, "lost contact with the daemon: {e}"),
            Self::Api(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for ClientError {}

impl From<io::Error> for ClientError {
    fn from(e: io::Error) -> Self {
        Self::Io(e)
    }
}

pub struct Client {
    stream: BufReader<UnixStream>,
    next_id: u64,
    events: VecDeque<Value>,
}

impl Client {
    pub fn connect(socket: &Path) -> Result<Self, ClientError> {
        let stream = UnixStream::connect(socket).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused => ClientError::NotRunning,
            _ => ClientError::Io(e),
        })?;
        Ok(Self {
            stream: BufReader::new(stream),
            next_id: 1,
            events: VecDeque::new(),
        })
    }

    pub fn stream(&self) -> &UnixStream {
        self.stream.get_ref()
    }

    pub fn call(&mut self, method: &str, params: Value) -> Result<Value, ClientError> {
        let id = self.next_id;
        self.next_id += 1;
        let request = json!({"id": id, "method": method, "params": params});
        self.stream
            .get_mut()
            .write_all(format!("{request}\n").as_bytes())?;
        loop {
            let mut msg = self.read()?;
            if msg.get("event").is_some() {
                self.events.push_back(msg);
            } else if let Some(e) = msg.get_mut("error") {
                let e = serde_json::from_value(e.take()).map_err(io::Error::from)?;
                return Err(ClientError::Api(e));
            } else if msg["id"] == id {
                return Ok(msg["result"].take());
            }
        }
    }

    /// Waits for the next event as `{"event": ..., "data": ...}`.
    pub fn next_event(&mut self) -> Result<Value, ClientError> {
        match self.events.pop_front() {
            Some(e) => Ok(e),
            None => self.read(),
        }
    }

    fn read(&mut self) -> Result<Value, ClientError> {
        let mut line = String::new();
        if self.stream.read_line(&mut line)? == 0 {
            return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
        }
        Ok(serde_json::from_str(&line).map_err(io::Error::from)?)
    }
}
