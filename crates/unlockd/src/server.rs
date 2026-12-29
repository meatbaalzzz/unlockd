//! The socket: one JSON object per line. Every client has a reader and a writer thread, so
//! a client that stalls or misbehaves only affects itself.

use std::fs::{self, Permissions};
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Value, json};
use zeroize::{Zeroize, Zeroizing};

use crate::error::{ApiError, ApiResult, Code};
use crate::log;
use crate::process::{contain, lock, spawn_thread};

pub const MAX_REQUEST: usize = 64 * 1024;
const MAX_CLIENTS: usize = 64;
/// Messages waiting for a client before it counts as stuck.
const QUEUE: usize = 128;
const WRITE_TIMEOUT: Duration = Duration::from_secs(2);

pub trait Handler: Send + Sync + 'static {
    fn call(&self, conn: &Arc<Conn>, method: &str, params: Value) -> ApiResult<Value>;
}

pub struct Conn {
    stream: UnixStream,
    queue: Mutex<Option<SyncSender<Arc<str>>>>,
    subscribed: AtomicBool,
    /// A request is being answered.
    busy: AtomicBool,
    pub pid: Option<rustix::process::Pid>,
}

impl Conn {
    /// Never blocks. A client whose queue is full is disconnected.
    pub fn send(&self, line: Arc<str>) {
        let queue = lock(&self.queue);
        if let Some(q) = queue.as_ref()
            && let Err(TrySendError::Full(_)) = q.try_send(line)
        {
            log!("warning: disconnecting a client that stopped reading");
            let _ = self.stream.shutdown(Shutdown::Both);
        }
    }

    /// Lets the writer finish what is queued and then stop.
    fn close_queue(&self) {
        lock(&self.queue).take();
    }

    fn write_all(&self, rx: &Receiver<Arc<str>>) {
        for line in rx {
            if (&self.stream).write_all(line.as_bytes()).is_err() {
                break;
            }
        }
        let _ = self.stream.shutdown(Shutdown::Both);
    }
}

#[derive(Default)]
pub struct Hub {
    clients: Mutex<Vec<Arc<Conn>>>,
}

pub fn event_line(event: &str, data: &impl Serialize) -> Arc<str> {
    #[derive(Serialize)]
    struct Event<'a, T> {
        event: &'a str,
        data: &'a T,
    }
    // Not through Value, which would print an f32 of 0.95 as 0.949999988079071.
    let text = serde_json::to_string(&Event { event, data }).expect("event types serialise");
    format!("{text}\n").into()
}

fn line(v: &Value) -> Arc<str> {
    format!("{v}\n").into()
}

impl Hub {
    pub fn emit(&self, event: &str, data: &impl Serialize) {
        self.emit_if(event, data, |_| true);
    }

    pub fn emit_if(&self, event: &str, data: &impl Serialize, wanted: impl Fn(&Conn) -> bool) {
        let clients = lock(&self.clients);
        let mut targets = clients
            .iter()
            .filter(|c| c.subscribed.load(Ordering::Acquire) && wanted(c))
            .peekable();
        if targets.peek().is_some() {
            let line = event_line(event, data);
            targets.for_each(|c| c.send(line.clone()));
        }
    }

    pub fn subscribe(&self, conn: &Conn) {
        // Under the list lock, so a subscription never lands in the middle of an event.
        let _clients = lock(&self.clients);
        conn.subscribed.store(true, Ordering::Release);
    }

    /// Delivers queued replies, then disconnects everyone.
    pub fn close(&self) {
        let limit = Instant::now() + WRITE_TIMEOUT;
        while Instant::now() < limit {
            let clients = lock(&self.clients).clone();
            if clients.is_empty() {
                break;
            }
            for c in clients.iter().filter(|c| !c.busy.load(Ordering::Acquire)) {
                c.close_queue();
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn add(&self, conn: &Arc<Conn>) -> bool {
        let mut clients = lock(&self.clients);
        let room = clients.len() < MAX_CLIENTS;
        if room {
            clients.push(conn.clone());
        }
        room
    }

    fn remove(&self, conn: &Arc<Conn>) {
        lock(&self.clients).retain(|c| !Arc::ptr_eq(c, conn));
    }
}

/// Binds the socket. The caller holds the instance lock, so an existing file is stale.
pub fn bind(path: &Path) -> io::Result<UnixListener> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    // The directory is already 0700, so nobody can connect before the mode is set.
    let listener = UnixListener::bind(path)?;
    fs::set_permissions(path, Permissions::from_mode(0o600))?;
    Ok(listener)
}

pub fn serve(listener: &UnixListener, hub: &Arc<Hub>, handler: &Arc<impl Handler>) {
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Err(e) = open(stream, hub, handler) {
                    log!("warning: cannot serve a client: {e}");
                }
            }
            Err(e) => {
                // Usually out of file descriptors, which would otherwise spin.
                log!("warning: accept failed: {e}");
                std::thread::sleep(Duration::from_millis(500));
            }
        }
    }
}

fn open(stream: UnixStream, hub: &Arc<Hub>, handler: &Arc<impl Handler>) -> io::Result<()> {
    stream.set_write_timeout(Some(WRITE_TIMEOUT))?;
    let pid = rustix::net::sockopt::socket_peercred(&stream)
        .ok()
        .map(|c| c.pid);
    let reader = stream.try_clone()?;
    let (tx, rx) = sync_channel(QUEUE);
    let conn = Arc::new(Conn {
        stream,
        queue: Mutex::new(Some(tx)),
        subscribed: AtomicBool::new(false),
        busy: AtomicBool::new(false),
        pid,
    });
    if !hub.add(&conn) {
        conn.send(line(&json!({
            "id": null,
            "error": ApiError::bad_request("too many clients")
        })));
        conn.close_queue();
        conn.write_all(&rx);
        return Ok(());
    }

    // The writer owns the client's place in the list: it ends last, after the final reply.
    let (c, h) = (conn.clone(), hub.clone());
    let started = spawn_thread("client-tx", move || {
        c.write_all(&rx);
        h.remove(&c);
    });
    if let Err(e) = started {
        hub.remove(&conn);
        return Err(e);
    }
    let (c, h) = (conn.clone(), handler.clone());
    let started = spawn_thread("client-rx", move || {
        let _closer = CloseOnDrop(&c);
        read_requests(reader, &c, &*h);
    });
    if started.is_err() {
        conn.close_queue();
    }
    started
}

/// Also runs when a request panics, so the client sees a closed socket and not silence.
struct CloseOnDrop<'a>(&'a Conn);

impl Drop for CloseOnDrop<'_> {
    fn drop(&mut self) {
        self.0.close_queue();
    }
}

/// Splits the stream into lines. Written by hand because a request may hold a password, and
/// this erases every byte once the request has been answered.
struct Lines<R> {
    stream: R,
    /// Always this full length; `filled` says how much of it is in use.
    buf: Zeroizing<Vec<u8>>,
    filled: usize,
}

enum Line {
    /// The first bytes of `buf`, without the newline. Call `consume` after use.
    Complete(usize),
    TooLong,
    End,
}

impl<R: Read> Lines<R> {
    fn new(stream: R) -> Self {
        Self {
            stream,
            buf: Zeroizing::new(vec![0; 4096]),
            filled: 0,
        }
    }

    fn next(&mut self) -> io::Result<Line> {
        let mut searched = 0;
        loop {
            if let Some(at) = self.buf[searched..self.filled]
                .iter()
                .position(|b| *b == b'\n')
            {
                let length = searched + at;
                return Ok(if length > MAX_REQUEST {
                    Line::TooLong
                } else {
                    Line::Complete(length)
                });
            }
            searched = self.filled;
            if self.filled > MAX_REQUEST {
                return Ok(Line::TooLong);
            }
            if self.filled == self.buf.len() {
                // Not Vec::resize, which would free the old bytes without erasing them.
                let mut larger = vec![0; self.buf.len() * 2];
                larger[..self.filled].copy_from_slice(&self.buf);
                self.buf = Zeroizing::new(larger);
            }
            match self.stream.read(&mut self.buf[self.filled..]) {
                Ok(0) if self.filled == 0 => return Ok(Line::End),
                Ok(0) => return Ok(Line::Complete(self.filled)),
                Ok(n) => self.filled += n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
    }

    /// Erases a line and its newline.
    fn consume(&mut self, length: usize) {
        let used = (length + 1).min(self.filled);
        self.buf.copy_within(used..self.filled, 0);
        self.buf[self.filled - used..self.filled].zeroize();
        self.filled -= used;
    }
}

fn read_requests(stream: UnixStream, conn: &Arc<Conn>, handler: &impl Handler) {
    let mut lines = Lines::new(stream);
    loop {
        match lines.next() {
            Ok(Line::Complete(length)) => {
                let request = lines.buf[..length].trim_ascii();
                if !request.is_empty() {
                    conn.busy.store(true, Ordering::Release);
                    conn.send(answer(request, conn, handler));
                    conn.busy.store(false, Ordering::Release);
                }
                lines.consume(length);
            }
            Ok(Line::TooLong) => {
                conn.send(reply(
                    &Value::Null,
                    Err(ApiError::bad_request("request too large")),
                ));
                return;
            }
            Ok(Line::End) | Err(_) => return,
        }
    }
}

fn answer(request: &[u8], conn: &Arc<Conn>, handler: &impl Handler) -> Arc<str> {
    // Errors do not quote the request: it may hold a password.
    let Ok(Value::Object(mut request)) = serde_json::from_slice(request) else {
        let e = ApiError::bad_request("expected one JSON object per line");
        return reply(&Value::Null, Err(e));
    };
    let id = request.remove("id").unwrap_or_default();
    let params = request.remove("params").unwrap_or_default();
    let result = match request.get("method").and_then(Value::as_str) {
        // A bug in one method costs that request, not the daemon.
        Some(method) => contain(|| handler.call(conn, method, params))
            .unwrap_or_else(|| Err(ApiError::new(Code::Io, "internal error"))),
        None => Err(ApiError::bad_request("missing method")),
    };
    reply(&id, result)
}

fn reply(id: &Value, result: ApiResult<Value>) -> Arc<str> {
    line(&match result {
        Ok(v) => json!({"id": id, "result": v}),
        Err(e) => json!({"id": id, "error": e}),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::{TestDir, test_dir};
    use std::io::{BufRead, BufReader};
    use std::path::PathBuf;

    struct Echo(Arc<Hub>);

    impl Handler for Echo {
        fn call(&self, conn: &Arc<Conn>, method: &str, params: Value) -> ApiResult<Value> {
            match method {
                "echo" => Ok(params),
                "subscribe" => {
                    self.0.subscribe(conn);
                    Ok(Value::Null)
                }
                "panic" => panic!("deliberate test panic"),
                _ => Err(ApiError::not_found("no such method")),
            }
        }
    }

    fn start(name: &str) -> (PathBuf, Arc<Hub>, TestDir) {
        let dir = test_dir(name);
        let path = dir.join("s");
        let listener = bind(&path).unwrap();
        let hub = Arc::new(Hub::default());
        let handler = Arc::new(Echo(hub.clone()));
        let h = hub.clone();
        spawn_thread("serve", move || serve(&listener, &h, &handler)).unwrap();
        (path, hub, dir)
    }

    struct Client(BufReader<UnixStream>);

    impl Client {
        fn new(path: &Path) -> Self {
            let s = UnixStream::connect(path).unwrap();
            s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            Self(BufReader::new(s))
        }
        fn send(&mut self, bytes: &[u8]) {
            self.0.get_mut().write_all(bytes).unwrap();
        }
        fn line(&mut self) -> Value {
            let mut l = String::new();
            self.0.read_line(&mut l).unwrap();
            serde_json::from_str(&l).unwrap_or_default()
        }
    }

    fn wait_until(what: impl Fn() -> bool) {
        let limit = Instant::now() + Duration::from_secs(5);
        while !what() {
            assert!(Instant::now() < limit, "timed out");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    #[test]
    fn requests_are_split_and_erased() {
        /// Hands out the input in small pieces.
        struct Trickle<'a>(&'a [u8], usize);
        impl Read for Trickle<'_> {
            fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
                let n = self.1.min(buf.len()).min(self.0.len());
                buf[..n].copy_from_slice(&self.0[..n]);
                self.0 = &self.0[n..];
                Ok(n)
            }
        }
        let long = "s".repeat(MAX_REQUEST);
        let input = format!("secret\n\n{long}\nlast");
        for step in [1, 7, 100_000] {
            let mut lines = Lines::new(Trickle(input.as_bytes(), step));
            for expected in ["secret", "", &long, "last"] {
                let Ok(Line::Complete(n)) = lines.next() else {
                    panic!("no line")
                };
                assert_eq!(&lines.buf[..n], expected.as_bytes());
                lines.consume(n);
                assert!(lines.buf[lines.filled..].iter().all(|b| *b == 0));
            }
            assert!(matches!(lines.next(), Ok(Line::End)));
        }
        for newline in ["", "\n"] {
            let input = format!("s{long}{newline}");
            let mut lines = Lines::new(input.as_bytes());
            assert!(matches!(lines.next(), Ok(Line::TooLong)));
        }
    }

    #[test]
    fn answers_and_survives_garbage() {
        let (path, _hub, _dir) = start("server-basic");
        let mode = fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        let mut c = Client::new(&path);
        c.send(b"not json\n[1]\n\n{\"id\":\"x\"}\n\xff\xfe\n");
        for id in [Value::Null, Value::Null, json!("x"), Value::Null] {
            let r = c.line();
            assert_eq!(
                (&r["id"], &r["error"]["code"]),
                (&id, &json!("bad_request"))
            );
        }
        c.send(b"{\"id\":7,\"method\":\"echo\",\"params\":{\"a\":1}}\n");
        assert_eq!(c.line(), json!({"id": 7, "result": {"a": 1}}));
    }

    #[test]
    fn a_request_without_a_newline_is_still_answered_after_a_half_close() {
        let (path, hub, _dir) = start("server-half");
        let mut c = Client::new(&path);
        c.send(b"{\"id\":1,\"method\":\"echo\"}");
        c.0.get_ref().shutdown(Shutdown::Write).unwrap();
        assert_eq!(c.line(), json!({"id": 1, "result": null}));
        wait_until(|| lock(&hub.clients).is_empty());
    }

    #[test]
    fn bad_clients_do_not_disturb_the_others() {
        let (path, hub, _dir) = start("server-bad");
        let mut good = Client::new(&path);
        let mut big = Client::new(&path);
        // The daemon may hang up before everything is written.
        let _ = big.0.get_mut().write_all(&vec![b'x'; MAX_REQUEST + 10]);
        assert_eq!(big.line()["error"]["message"], "request too large");
        assert_eq!(big.line(), Value::Null, "disconnected");
        let mut broken = Client::new(&path);
        broken.send(b"{\"method\":\"panic\"}\n{\"id\":2,\"method\":\"echo\"}\n");
        assert_eq!(broken.line()["error"]["message"], "internal error");
        assert_eq!(broken.line()["id"], 2, "still served");
        drop(broken);
        good.send(b"{\"id\":1,\"method\":\"echo\"}\n");
        assert_eq!(good.line()["id"], 1);
        wait_until(|| lock(&hub.clients).len() == 1);
    }

    #[test]
    fn a_subscriber_that_stops_reading_is_dropped_without_delay() {
        let (path, hub, _dir) = start("server-slow");
        let mut slow = Client::new(&path);
        let mut fast = Client::new(&path);
        for c in [&mut slow, &mut fast] {
            c.send(b"{\"method\":\"subscribe\"}\n");
            c.line();
        }
        let payload = "x".repeat(8192);
        let started = Instant::now();
        for i in 0..400 {
            hub.emit("tick", &json!({"i": i, "p": payload}));
            assert_eq!(fast.line()["data"]["i"], i);
        }
        assert!(started.elapsed() < WRITE_TIMEOUT);
        wait_until(|| lock(&hub.clients).len() == 1);
    }

    #[test]
    fn closing_delivers_queued_messages_first() {
        let (path, hub, _dir) = start("server-close");
        let mut c = Client::new(&path);
        c.send(b"{\"method\":\"subscribe\"}\n");
        c.line();
        hub.emit("bye", &1);
        hub.close();
        assert_eq!(c.line()["event"], "bye");
        assert_eq!(c.line(), Value::Null);
    }

    #[test]
    fn the_number_of_clients_is_limited() {
        let (path, _hub, _dir) = start("server-many");
        let mut clients: Vec<_> = (0..MAX_CLIENTS).map(|_| Client::new(&path)).collect();
        clients[MAX_CLIENTS - 1].send(b"{\"id\":1,\"method\":\"echo\"}\n");
        assert_eq!(clients[MAX_CLIENTS - 1].line()["id"], 1);
        assert_eq!(
            Client::new(&path).line()["error"]["message"],
            "too many clients"
        );
    }
}
