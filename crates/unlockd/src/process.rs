//! Threads and child processes.

use std::env;
use std::io;
use std::os::unix::process::CommandExt;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;

use crate::log;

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
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .envs(graphical_env())
        .process_group(0)
        .spawn()?;
    let pid = child.id();
    if let Err(e) = spawn_thread("reaper", move || on_exit(child.wait().ok())) {
        log!("warning: cannot watch process {pid}: {e}");
    }
    Ok(pid)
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
    fn only_display_variables_are_imported() {
        let env = parse_env("HOME=/x\nWAYLAND_DISPLAY=wayland-1\nDISPLAY=$'a b'\nTOKEN=secret\n");
        assert_eq!(env, [("WAYLAND_DISPLAY".into(), "wayland-1".into())]);
    }
}
