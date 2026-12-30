//! Threads and child processes.

use std::env;
use std::io;
use std::os::unix::process::CommandExt;
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread;
use std::time::Duration;

use rustix::io::Errno;
use rustix::process::{
    DumpableBehavior, Pid, Resource, Rlimit, Signal, getpgid, getpid, getrlimit, kill_process,
    set_dumpable_behavior, setrlimit, test_kill_process_group,
};

use crate::log;

/// The core size limit this process was given, for the programs it starts.
static CORE_LIMIT: OnceLock<Rlimit> = OnceLock::new();

/// Keeps passwords, tokens and achievement logic out of core dumps and away from other
/// programs of the user, and out of panic messages. Call it before anything else.
pub fn harden() -> io::Result<()> {
    // Also covers crash handlers behind a pipe, which ignore the size limit.
    set_dumpable_behavior(DumpableBehavior::NotDumpable)?;
    let given = getrlimit(Resource::Core);
    let _ = CORE_LIMIT.set(given);
    let none = Rlimit {
        current: Some(0),
        // Lowering the maximum could not be undone for the programs we start.
        maximum: given.maximum,
    };
    setrlimit(Resource::Core, none)?;
    set_hook(Box::new(|info| {
        // The message itself may quote data.
        match info.location() {
            Some(l) => log!("error: internal failure at {}:{}", l.file(), l.line()),
            None => log!("error: internal failure"),
        }
    }));
    Ok(())
}

/// Runs one unit of work whose failure must not stop the work after it. The panic hook has
/// already logged the reason when this returns `None`.
pub fn contain<T>(f: impl FnOnce() -> T) -> Option<T> {
    catch_unwind(AssertUnwindSafe(f)).ok()
}

static FAILED: AtomicBool = AtomicBool::new(false);

/// Whether the daemon is stopping because a vital thread ended by a panic.
pub fn has_failed() -> bool {
    FAILED.load(Ordering::Acquire)
}

/// Like [`spawn_thread`], for threads the daemon is useless without. If one panics the
/// daemon stops with an error, so that systemd starts a healthy one.
pub fn spawn_vital(name: &'static str, f: impl FnOnce() + Send + 'static) -> io::Result<()> {
    spawn_thread(name, move || {
        run_vital(f, || {
            log!("error: the {name} thread failed; stopping");
            FAILED.store(true, Ordering::Release);
            let _ = kill_process(getpid(), Signal::TERM);
            // In case the orderly way out is what broke.
            thread::sleep(Duration::from_secs(15));
            std::process::exit(1);
        });
    })
}

fn run_vital(f: impl FnOnce(), failed: impl FnOnce()) {
    if contain(f).is_none() {
        failed();
    }
}

/// A panic in one client's thread must not take the daemon down with it.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn spawn_thread(name: &str, f: impl FnOnce() + Send + 'static) -> io::Result<()> {
    thread::Builder::new()
        .name(name.into())
        .stack_size(1 << 20)
        .spawn(f)
        .map(drop)
}

/// Starts a detached process and calls `on_exit` from another thread when it ends.
/// Its own process group keeps it alive when the daemon's terminal closes.
pub fn spawn_detached(
    cmd: &mut Command,
    on_exit: impl FnOnce(Option<ExitStatus>) + Send + 'static,
) -> io::Result<u32> {
    if let Some(limit) = CORE_LIMIT.get() {
        // SAFETY: setrlimit is async-signal-safe, and the closure does not allocate.
        unsafe {
            cmd.pre_exec(|| Ok(setrlimit(Resource::Core, *limit)?));
        }
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .envs(graphical_env())
        .process_group(0)
        .spawn()?;
    let pid = child.id();
    if let Err(e) = spawn_thread("reaper", move || {
        let status = child.wait().ok();
        contain(|| on_exit(status));
    }) {
        log!("warning: cannot watch process {pid}: {e}");
    }
    Ok(pid)
}

/// The program behind a session, whose id starts with its pid.
pub fn session_pid(session_id: &str) -> Option<u32> {
    session_id.split_once('-')?.0.parse().ok()
}

/// The process group of the program behind a session. `spawn_detached` gives each program its
/// own group, and what it starts stays in it.
pub fn session_group(session_id: &str) -> Option<u32> {
    let pid = Pid::from_raw(session_pid(session_id)?.try_into().ok()?)?;
    getpgid(Some(pid)).ok()?.as_raw_pid().try_into().ok()
}

pub fn group_is_gone(group: u32) -> bool {
    let group = i32::try_from(group).ok().and_then(Pid::from_raw);
    group.is_none_or(|g| test_kill_process_group(g) == Err(Errno::SRCH))
}

const GRAPHICAL: &[&str] = &[
    "WAYLAND_DISPLAY",
    "DISPLAY",
    "XAUTHORITY",
    "XDG_CURRENT_DESKTOP",
    "XDG_SESSION_TYPE",
    "HYPRLAND_INSTANCE_SIGNATURE",
    "SWAYSOCK",
];

/// systemd starts the daemon at login, often before the compositor exists, so the display
/// variables may only be known to the user manager.
fn graphical_env() -> Vec<(String, String)> {
    if env::var_os("WAYLAND_DISPLAY").is_some() || env::var_os("DISPLAY").is_some() {
        return Vec::new();
    }
    match Command::new("systemctl")
        .args(["--user", "show-environment"])
        .stdin(Stdio::null())
        .output()
    {
        Ok(out) => parse_env(&String::from_utf8_lossy(&out.stdout)),
        Err(_) => Vec::new(),
    }
}

fn parse_env(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|l| l.split_once('='))
        // `$'...'` marks values that systemd had to escape; none of ours need it.
        .filter(|(k, v)| GRAPHICAL.contains(k) && !v.starts_with("$'"))
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

/// A folder for one test, removed when it goes out of scope, also when the test fails.
#[cfg(test)]
pub struct TestDir(std::path::PathBuf);

#[cfg(test)]
impl std::ops::Deref for TestDir {
    type Target = std::path::Path;
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

#[cfg(test)]
impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
pub fn test_dir(name: &str) -> TestDir {
    let dir = env::temp_dir().join(format!("unlockd-test-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    TestDir(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failure_of_a_vital_thread_is_noticed() {
        let mut failed = false;
        run_vital(|| {}, || failed = true);
        assert!(!failed);
        run_vital(|| panic!("deliberate test panic"), || failed = true);
        assert!(failed);
    }

    #[test]
    fn only_display_variables_are_imported() {
        let env = parse_env("HOME=/x\nWAYLAND_DISPLAY=wayland-1\nDISPLAY=$'a b'\nTOKEN=secret\n");
        assert_eq!(env, [("WAYLAND_DISPLAY".into(), "wayland-1".into())]);
    }
}
