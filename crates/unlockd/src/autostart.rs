//! Start at login, through a systemd user unit.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde::{Deserialize, Serialize};

use crate::error::{ApiError, ApiResult, Code};
use crate::paths::config_home;

const UNIT: &str = "unlockd.service";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    pub enabled: bool,
    pub supported: bool,
}

fn unit_path() -> io::Result<PathBuf> {
    Ok(config_home()?.join("systemd/user").join(UNIT))
}

fn systemctl(args: &[&str]) -> io::Result<Output> {
    Command::new("systemctl")
        .arg("--user")
        .args(args)
        .stdin(Stdio::null())
        .output()
}

pub fn get() -> State {
    match systemctl(&["is-enabled", UNIT]) {
        Ok(out) => State {
            enabled: out.stdout.trim_ascii() == b"enabled",
            // Without a user manager systemctl cannot reach the bus.
            supported: !String::from_utf8_lossy(&out.stderr).contains("Failed to connect"),
        },
        Err(_) => State {
            enabled: false,
            supported: false,
        },
    }
}

pub fn set(enabled: bool) -> ApiResult<State> {
    if !get().supported {
        return Err(ApiError::unsupported(
            "starting at login needs a systemd user session",
        ));
    }
    let path = unit_path()?;
    if enabled {
        let program = std::env::current_exe()?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("service.tmp");
        fs::write(&tmp, unit(&program)?)?;
        fs::rename(&tmp, &path)?;
        run(&["daemon-reload"])?;
        run(&["enable", UNIT])?;
    } else if get().enabled {
        run(&["disable", UNIT])?;
        match fs::remove_file(&path) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
        run(&["daemon-reload"])?;
    }
    Ok(get())
}

fn run(args: &[&str]) -> ApiResult<()> {
    let out = systemctl(args)?;
    if out.status.success() {
        return Ok(());
    }
    let reason = String::from_utf8_lossy(&out.stderr).trim().to_string();
    Err(ApiError::new(
        Code::Io,
        format!("systemctl {} failed: {reason}", args[0]),
    ))
}

fn unit(program: &Path) -> io::Result<String> {
    let program = program
        .to_str()
        .filter(|p| !p.contains(['\n', '\r']))
        .ok_or_else(|| io::Error::other("the path of the daemon cannot be written in a unit"))?;
    // Inside quotes systemd still expands %, $ and backslashes.
    let program = program
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('%', "%%")
        .replace('$', "$$");
    // KillMode=process: games started from Unlockd live in this unit's control group and
    // must survive a restart of the daemon.
    Ok(format!(
        "[Unit]\n\
         Description=Unlockd, RetroAchievements for PC ports\n\
         \n\
         [Service]\n\
         ExecStart=\"{program}\"\n\
         Restart=on-failure\n\
         RestartSec=5\n\
         KillMode=process\n\
         \n\
         [Install]\n\
         WantedBy=default.target\n"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_program_path_is_quoted_for_systemd() {
        let text = unit(Path::new("/opt/my \"100%\" $x/unlockd")).unwrap();
        assert!(text.contains(r#"ExecStart="/opt/my \"100%%\" $$x/unlockd""#));
        assert!(text.contains("KillMode=process"));
        assert!(unit(Path::new("/a\nExecStart=/bin/sh")).is_err());
    }
}
