//! Sleeps on inotify until Quiver changes its files.

use std::io;
use std::mem::MaybeUninit;
use std::os::fd::OwnedFd;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rustix::event::{EventfdFlags, PollFd, PollFlags, Timespec, eventfd, poll};
use rustix::fs::inotify;
use rustix::io::Errno;

use crate::log;
use crate::process::{contain, lock, spawn_vital};
use crate::quiver;

/// Quiver writes several files in a row, some more than once.
const SETTLE: Duration = Duration::from_millis(400);

pub struct Watcher {
    target: Arc<Mutex<Option<PathBuf>>>,
    wake: Arc<OwnedFd>,
}

impl Watcher {
    /// Calls `changed` shortly after Quiver's files change.
    pub fn start(changed: impl Fn() + Send + 'static) -> io::Result<Self> {
        let target = Arc::new(Mutex::new(None));
        let wake = Arc::new(eventfd(0, EventfdFlags::CLOEXEC | EventfdFlags::NONBLOCK)?);
        let events = inotify::init(inotify::CreateFlags::CLOEXEC | inotify::CreateFlags::NONBLOCK)?;
        let (t, w) = (target.clone(), wake.clone());
        spawn_vital("quiver", move || {
            if let Err(e) = run(&events, &w, &t, &changed) {
                log!("warning: no longer watching Quiver: {e}");
            }
        })?;
        Ok(Self { target, wake })
    }

    /// Watches another folder, or none.
    pub fn set(&self, dir: Option<PathBuf>) {
        let mut target = lock(&self.target);
        if *target != dir {
            *target = dir;
            let _ = rustix::io::write(&*self.wake, &1u64.to_ne_bytes());
        }
    }
}

fn run(
    events: &OwnedFd,
    wake: &OwnedFd,
    target: &Mutex<Option<PathBuf>>,
    changed: &impl Fn(),
) -> io::Result<()> {
    let mut watch: Option<i32> = None;
    let mut due: Option<Instant> = None;
    let mut buf = [MaybeUninit::uninit(); 4096];
    loop {
        let timeout = due.map(|t| t.saturating_duration_since(Instant::now()));
        let timeout = timeout.map(|t| Timespec {
            tv_sec: t.as_secs() as i64,
            tv_nsec: i64::from(t.subsec_nanos()),
        });
        let mut fds = [
            PollFd::new(events, PollFlags::IN),
            PollFd::new(wake, PollFlags::IN),
        ];
        match poll(&mut fds, timeout.as_ref()) {
            Ok(_) | Err(Errno::INTR) => {}
            Err(e) => return Err(e.into()),
        }

        if rustix::io::read(wake, &mut [0u8; 8]).is_ok() {
            if let Some(w) = watch.take() {
                // Already gone if the folder was deleted.
                let _ = inotify::remove_watch(events, w);
            }
            if let Some(dir) = lock(target).clone() {
                use inotify::WatchFlags as F;
                let flags = F::CLOSE_WRITE | F::MOVED_TO | F::DELETE | F::ONLYDIR;
                match inotify::add_watch(events, &dir, flags) {
                    Ok(w) => watch = Some(w),
                    Err(e) => log!("warning: cannot watch {}: {e}", dir.display()),
                }
            }
        }

        let mut reader = inotify::Reader::new(events, &mut buf);
        loop {
            match reader.next() {
                Ok(e) => {
                    let ours = e
                        .file_name()
                        .and_then(|n| n.to_str().ok())
                        .is_some_and(|n| quiver::FILES.contains(&n));
                    if ours {
                        due = Some(Instant::now() + SETTLE);
                    }
                }
                Err(Errno::AGAIN) => break,
                Err(Errno::INTR) => {}
                Err(e) => return Err(e.into()),
            }
        }
        if due.is_some_and(|t| t <= Instant::now()) {
            due = None;
            contain(changed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::test_dir;
    use std::fs;
    use std::sync::mpsc::{RecvTimeoutError, channel};

    #[test]
    fn reports_bursts_once_and_ignores_other_files() {
        let dir = test_dir("watch");
        let (tx, rx) = channel();
        let w = Watcher::start(move || tx.send(()).unwrap()).unwrap();
        w.set(Some(dir.to_path_buf()));
        std::thread::sleep(Duration::from_millis(100));
        fs::write(dir.join("account.json"), "x").unwrap();
        assert_eq!(rx.recv_timeout(SETTLE * 2), Err(RecvTimeoutError::Timeout));
        for _ in 0..5 {
            fs::write(dir.join("installs.json.tmp"), "{}").unwrap();
            fs::rename(dir.join("installs.json.tmp"), dir.join("installs.json")).unwrap();
        }
        rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(rx.recv_timeout(SETTLE * 2), Err(RecvTimeoutError::Timeout));

        w.set(None);
        std::thread::sleep(Duration::from_millis(100));
        fs::write(dir.join("installs.json"), "{}").unwrap();
        assert_eq!(rx.recv_timeout(SETTLE * 2), Err(RecvTimeoutError::Timeout));
    }
}
