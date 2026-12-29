//! Start at login, through a systemd user unit.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde::{Deserialize, Serialize};

use crate::error::{ApiError, ApiResult, Code};
use crate::paths::{config_home, is_executable};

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
    match is_enabled() {
        // An AppImage may have been moved or deleted since the unit was written.
        Ok(state) => State {
            enabled: state.enabled && !target_is_gone(),
            ..state
        },
        Err(_) => State {
            enabled: false,
            supported: false,
        },
    }
}

/// What systemd says, whether or not the unit can still start.
fn is_enabled() -> io::Result<State> {
    let out = systemctl(&["is-enabled", UNIT])?;
    Ok(State {
        enabled: out.stdout.trim_ascii() == b"enabled",
        // Without a user manager systemctl cannot reach the bus.
        supported: !String::from_utf8_lossy(&out.stderr).contains("Failed to connect"),
    })
}

fn target_is_gone() -> bool {
    // Without a unit of our own, the enabled one belongs to a package.
    unit_path()
        .and_then(fs::read_to_string)
        .is_ok_and(|text| !target(&text).is_some_and(|p| is_executable(&p)))
}

pub fn set(enabled: bool) -> ApiResult<State> {
    let current = is_enabled()
        .ok()
        .filter(|s| s.supported)
        .ok_or_else(|| ApiError::unsupported("starting at login needs a systemd user session"))?;
    let path = unit_path()?;
    if enabled {
        let (program, args) = command()?;
        let text = unit(&program, args)?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("service.tmp");
        fs::write(&tmp, text)?;
        fs::rename(&tmp, &path)?;
        run(&["daemon-reload"])?;
        run(&["enable", UNIT])?;
    } else if current.enabled {
        run(&["disable", UNIT])?;
        match fs::remove_file(&path) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
        run(&["daemon-reload"])?;
    }
    Ok(get())
}

/// What to run at login: this program, or the AppImage it came in. The latter is mounted on
/// a temporary folder, so the path of the program itself is useless after a reboot.
fn command() -> ApiResult<(PathBuf, &'static str)> {
    let program = std::env::current_exe()?;
    let Some(image) = std::env::var_os("APPIMAGE").map(PathBuf::from) else {
        return Ok((program, ""));
    };
    // Programs started from some other AppImage, such as a launcher, inherit its variables.
    let foreign = std::env::var_os("APPDIR").is_some_and(|dir| {
        let dir = PathBuf::from(dir);
        !program.starts_with(fs::canonicalize(&dir).unwrap_or(dir))
    });
    if foreign {
        return Ok((program, ""));
    }
    if !image.is_absolute() || !image.is_file() {
        return Err(ApiError::not_found(
            "the AppImage was moved or deleted; open it again from where it is now",
        ));
    }
    // `daemon` is handled by packaging/appimage/AppRun.
    Ok((image, " daemon"))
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

/// Starts programs whose path systemd refuses, which it does for quotes and backslashes in
/// the program but not in its arguments.
const SHELL: &str = r#"/bin/sh -c "exec \"$$0\" \"$$@\"""#;

/// `args` must be plain words with a space before each.
fn unit(program: &Path, args: &str) -> io::Result<String> {
    let program = program
        .to_str()
        .filter(|p| !p.contains(char::is_control))
        .ok_or_else(|| io::Error::other("the path of the daemon cannot be written in a unit"))?;
    let quoted = program
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('%', "%%");
    let command = if program.contains(['"', '\'', '\\']) {
        // Unlike the program, arguments have their variables expanded.
        format!("{SHELL} \"{}\"{args}", quoted.replace('$', "$$"))
    } else {
        format!("\"{quoted}\"{args}")
    };
    // KillMode=process: games started from Unlockd live in this unit's control group and
    // must survive a restart of the daemon.
    Ok(format!(
        "[Unit]\n\
         Description=Unlockd, RetroAchievements for PC ports\n\
         \n\
         [Service]\n\
         ExecStart={command}\n\
         Restart=on-failure\n\
         RestartSec=5\n\
         KillMode=process\n\
         \n\
         [Install]\n\
         WantedBy=default.target\n"
    ))
}

/// The program a unit starts: the reverse of [`unit`], which also reads plain hand-written
/// units.
fn target(unit: &str) -> Option<PathBuf> {
    let command = unit
        .lines()
        .find_map(|l| l.trim().strip_prefix("ExecStart="))?
        .trim();
    let (text, in_shell) = match command.strip_prefix(SHELL) {
        Some(rest) => (rest.trim_start(), true),
        None => (command, false),
    };
    let mut path = String::new();
    let quoted = text.starts_with('"');
    let mut chars = text.chars().skip(usize::from(quoted));
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted => break,
            c if !quoted && c.is_whitespace() => break,
            '\\' => path.extend(chars.next()),
            c => path.push(c),
        }
    }
    let path = path.replace("%%", "%");
    Some(PathBuf::from(if in_shell {
        path.replace("$$", "$")
    } else {
        path
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exec_line(program: &str, args: &str) -> String {
        let text = unit(Path::new(program), args).unwrap();
        assert!(text.contains("KillMode=process"));
        assert_eq!(target(&text), Some(program.into()), "round trip");
        text.lines()
            .find_map(|l| l.strip_prefix("ExecStart="))
            .unwrap()
            .into()
    }

    #[test]
    fn the_program_path_is_quoted_for_systemd() {
        assert_eq!(exec_line("/usr/bin/unlockd", ""), r#""/usr/bin/unlockd""#);
        // systemd expands % in the program, but not $.
        assert_eq!(
            exec_line("/opt/my 100% $x/U.AppImage", " daemon"),
            r#""/opt/my 100%% $x/U.AppImage" daemon"#
        );
    }

    #[test]
    fn paths_systemd_refuses_go_through_a_shell() {
        let shell = r#"/bin/sh -c "exec \"$$0\" \"$$@\"" "#;
        assert_eq!(
            exec_line("/home/o'neil/U.AppImage", " daemon"),
            format!(r#"{shell}"/home/o'neil/U.AppImage" daemon"#)
        );
        assert_eq!(
            exec_line(r#"/a "b" \c $d 1%/U"#, ""),
            format!(r#"{shell}"/a \"b\" \\c $$d 1%%/U""#)
        );
        for bad in ["/a\nExecStart=/bin/sh", "/a\tb", "/a\u{7f}"] {
            assert!(unit(Path::new(bad), "").is_err());
        }
    }

    #[test]
    fn hand_written_units_are_understood() {
        let read = |line: &str| target(&format!("[Service]\n{line}\nRestart=no\n"));
        assert_eq!(
            read("ExecStart=/usr/bin/unlockd"),
            Some("/usr/bin/unlockd".into())
        );
        assert_eq!(
            read(r#" ExecStart="/my games/U.AppImage" daemon"#),
            Some("/my games/U.AppImage".into())
        );
        assert_eq!(read("Type=simple"), None);
    }
}
