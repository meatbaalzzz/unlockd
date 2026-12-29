//! Starts the daemon when nobody else has.

use std::env;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

const NAME: &str = "unlockd";
const PATIENCE: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// There is no such program on this computer.
    Missing,
    /// It could not start, or it ended at once. The text is for people who can use it.
    Broken(String),
}

/// A daemon that was started and has not answered yet.
#[derive(Debug)]
pub struct Starting {
    since: Instant,
    ended: Receiver<String>,
}

impl Starting {
    pub fn failure(&self) -> Option<Failure> {
        match self.ended.try_recv() {
            Ok(status) => Some(Failure::Broken(status)),
            Err(_) if self.since.elapsed() > PATIENCE => {
                Some(Failure::Broken("it started but does not answer".into()))
            }
            Err(_) => None,
        }
    }
}

fn runnable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

/// Next to this program, then in `PATH`, then `UNLOCKD_BIN`.
fn find() -> Option<PathBuf> {
    let beside = env::current_exe().ok().map(|p| p.with_file_name(NAME));
    let path = env::var_os("PATH").unwrap_or_default();
    beside
        .into_iter()
        .chain(
            env::split_paths(&path)
                .filter(|d| d.is_absolute())
                .map(|d| d.join(NAME)),
        )
        .chain(env::var_os("UNLOCKD_BIN").map(PathBuf::from))
        .find(|p| runnable(p))
}

pub fn start() -> Result<Starting, Failure> {
    launch(&find().ok_or(Failure::Missing)?)
}

fn launch(program: &Path) -> Result<Starting, Failure> {
    let mut child = Command::new(program)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        // Its own group, so that it outlives this window and the terminal behind it.
        .process_group(0)
        .spawn()
        .map_err(|e| Failure::Broken(format!("{}: {e}", program.display())))?;
    let (tx, ended) = channel();
    let program = program.display().to_string();
    std::thread::spawn(move || {
        if let Ok(status) = child.wait() {
            let _ = tx.send(format!("{program}: {status}"));
        }
    });
    Ok(Starting {
        since: Instant::now(),
        ended,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_that_ends_at_once_is_a_failure_with_its_status() {
        let starting = launch(Path::new("/bin/false")).unwrap();
        let limit = Instant::now() + Duration::from_secs(5);
        let failure = loop {
            if let Some(f) = starting.failure() {
                break f;
            }
            assert!(Instant::now() < limit);
            std::thread::sleep(Duration::from_millis(10));
        };
        assert_eq!(
            failure,
            Failure::Broken("/bin/false: exit status: 1".into())
        );
    }

    #[test]
    fn a_file_that_is_not_a_program_is_a_failure() {
        assert!(matches!(
            launch(Path::new("/etc/hostname")),
            Err(Failure::Broken(_))
        ));
        assert!(!runnable(Path::new("/etc")));
    }
}
