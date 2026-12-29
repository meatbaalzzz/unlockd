//! Watches the ports directory and starts a session for every port that appears.
//!
//! The thread sleeps in `poll` without a timeout, so an engine with no ports never wakes up.

use std::fs::{DirBuilder, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::sync::mpsc::channel;
use std::thread::JoinHandle;
use std::time::Duration;

use crate::port::{OpenError, PortFile, lock_held};
use crate::session::{Msg, Session};
use crate::{Room, Shared};

/// Nobody runs this many games. A broken program that spams files should not get a thread
/// for each.
const MAX_SESSIONS: usize = 16;
/// A port locks its temporary file right after creating it. Older ones without a lock were
/// left by a crash.
const ABANDONED_AFTER: Duration = Duration::from_secs(60);

pub struct Supervisor {
    shared: Arc<Shared>,
    watch: File,
    threads: Vec<JoinHandle<()>>,
    /// Ports are waiting for a session to end.
    full: bool,
}

macro_rules! log {
    ($($arg:tt)*) => {{
        // Not eprintln!, which panics when stderr is closed.
        let _ = writeln!(io::stderr(), $($arg)*);
    }};
}

fn owned_file(fd: libc::c_int) -> io::Result<File> {
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { File::from_raw_fd(fd) })
}

pub fn event_fd() -> io::Result<File> {
    owned_file(unsafe { libc::eventfd(0, libc::EFD_CLOEXEC | libc::EFD_NONBLOCK) })
}

fn watch(dir: &Path) -> io::Result<File> {
    DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    let meta = std::fs::symlink_metadata(dir)?;
    if !meta.is_dir() || meta.uid() != unsafe { libc::geteuid() } {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the ports directory belongs to someone else",
        ));
    }
    let file = owned_file(unsafe { libc::inotify_init1(libc::IN_CLOEXEC | libc::IN_NONBLOCK) })?;
    let path = std::ffi::CString::new(dir.as_os_str().as_bytes())?;
    let mask = libc::IN_MOVED_TO | libc::IN_DELETE_SELF | libc::IN_MOVE_SELF | libc::IN_ONLYDIR;
    if unsafe { libc::inotify_add_watch(file.as_raw_fd(), path.as_ptr(), mask) } < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(file)
}

/// `<pid>-<8 hex>.<extension>` without the extension.
fn session_id<'a>(name: &'a str, extension: &str) -> Option<&'a str> {
    let id = name.strip_suffix(extension)?;
    let (pid, tag) = id.split_once('-')?;
    let ok = !pid.is_empty()
        && pid.len() <= 10
        && pid.bytes().all(|b| b.is_ascii_digit())
        && tag.len() == 8
        && tag.bytes().all(|b| b.is_ascii_hexdigit());
    ok.then_some(id)
}

impl Supervisor {
    pub fn new(shared: Arc<Shared>) -> io::Result<Supervisor> {
        Ok(Supervisor {
            watch: watch(&shared.ports_dir)?,
            shared,
            threads: Vec::new(),
            full: false,
        })
    }

    pub fn run(mut self) {
        self.scan();
        let mut watching = true;
        loop {
            let mut fds =
                [self.shared.wake.as_raw_fd(), self.watch.as_raw_fd()].map(|fd| libc::pollfd {
                    fd,
                    events: libc::POLLIN,
                    revents: 0,
                });
            let count = if watching { 2 } else { 1 };
            let ready = unsafe { libc::poll(fds.as_mut_ptr(), count, -1) };
            if ready < 0 {
                if io::Error::last_os_error().kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                break;
            }
            if fds[0].revents != 0 {
                let _ = (&self.shared.wake).read(&mut [0; 8]);
                if self.shared.stopping.load(Ordering::Relaxed) {
                    break;
                }
                if std::mem::take(&mut self.full) {
                    self.scan();
                }
            }
            if self.read_events() {
                // The directory was replaced or events were lost.
                match watch(&self.shared.ports_dir) {
                    Ok(w) => {
                        self.watch = w;
                        self.scan();
                    }
                    Err(e) => {
                        log!("unlockd: cannot watch the ports directory: {e}");
                        watching = false;
                    }
                }
            }
        }
        self.shared.broadcast(|| Msg::Stop);
        for thread in self.threads {
            let _ = thread.join();
        }
    }

    /// Handles pending events. Returns `true` if the watch has to be set up again.
    fn read_events(&mut self) -> bool {
        const EVENT: usize = size_of::<libc::inotify_event>();
        let mut buffer = [0u8; 4096];
        loop {
            let length = match self.watch.read(&mut buffer) {
                Ok(0) | Err(_) => return false,
                Ok(n) => n,
            };
            let mut at = 0;
            while at + EVENT <= length {
                // struct inotify_event { int wd; uint32_t mask, cookie, len; char name[]; }
                let field = |i: usize| {
                    let mut word = [0; 4];
                    word.copy_from_slice(&buffer[at + i..at + i + 4]);
                    u32::from_ne_bytes(word)
                };
                let (mask, name_length) = (field(4), field(12) as usize);
                let name = &buffer[at + EVENT..at + EVENT + name_length];
                let name = name.split(|b| *b == 0).next().unwrap_or_default();
                if mask & (libc::IN_DELETE_SELF | libc::IN_MOVE_SELF | libc::IN_Q_OVERFLOW) != 0 {
                    return true;
                }
                if let Ok(name) = std::str::from_utf8(name) {
                    self.connect(name);
                }
                at += EVENT + name_length;
            }
        }
    }

    fn scan(&mut self) {
        let Ok(entries) = std::fs::read_dir(&self.shared.ports_dir) else {
            return;
        };
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                if session_id(name, ".tmp").is_some() {
                    remove_abandoned(&entry.path());
                } else {
                    self.connect(name);
                }
            }
        }
    }

    fn connect(&mut self, name: &str) {
        let Some(id) = session_id(name, ".umc") else {
            return;
        };
        self.threads.retain(|t| !t.is_finished());
        match self.shared.room(id, MAX_SESSIONS) {
            Room::Free => {}
            Room::Taken => return,
            Room::Full => {
                self.full = true;
                return;
            }
        }
        let path = self.shared.ports_dir.join(name);
        let port = match PortFile::open(&path) {
            Ok(port) => port,
            Err(OpenError::Stale) => {
                let _ = std::fs::remove_file(&path);
                return;
            }
            Err(OpenError::Malformed(reason)) => {
                log!("unlockd: ignoring {name}: {reason}");
                return;
            }
            // Usually a port that opened and closed before we got here.
            Err(OpenError::Io(e)) if e.kind() == io::ErrorKind::NotFound => return,
            Err(OpenError::Io(e)) => {
                log!("unlockd: cannot open {name}: {e}");
                return;
            }
        };
        let (tx, rx) = channel();
        let session = Session::new(
            Arc::clone(&self.shared),
            id.to_owned(),
            path,
            port,
            rx,
            tx.clone(),
        );
        self.shared.register(tx, session.info().clone());
        self.threads.push(std::thread::spawn(move || session.run()));
    }
}

fn remove_abandoned(path: &Path) {
    let old = std::fs::symlink_metadata(path)
        .and_then(|m| m.modified())
        .is_ok_and(|t| t.elapsed().is_ok_and(|age| age > ABANDONED_AFTER));
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
        .open(path);
    if old && file.is_ok_and(|f| matches!(lock_held(&f), Ok(false))) {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::session_id;

    #[test]
    fn only_contract_names_are_ports() {
        assert_eq!(session_id("12-0123abcd.umc", ".umc"), Some("12-0123abcd"));
        for bad in [
            "12-0123abcd.tmp",
            "-0123abcd.umc",
            "12-0123abc.umc",
            "12-0123abcz.umc",
            "../12-0123abcd.umc",
            "notes.umc",
        ] {
            assert_eq!(session_id(bad, ".umc"), None, "{bad}");
        }
    }
}
