use std::env;
use std::ffi::OsString;
use std::fs::{self, DirBuilder, Permissions};
use std::io;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Paths {
    pub runtime: PathBuf,
    pub config: PathBuf,
    pub data: PathBuf,
}

impl Paths {
    pub fn from_env() -> io::Result<Self> {
        Ok(Self {
            runtime: runtime_dir()?,
            config: match absolute("UNLOCKD_CONFIG_DIR") {
                Some(p) => p,
                None => config_home()?.join("unlockd"),
            },
            data: match absolute("UNLOCKD_DATA_DIR") {
                Some(p) => p,
                None => data_home()?.join("unlockd"),
            },
        })
    }

    pub fn socket(&self) -> PathBuf {
        self.runtime.join("daemon.sock")
    }
    pub fn lock(&self) -> PathBuf {
        self.runtime.join("daemon.lock")
    }
    pub fn ports(&self) -> PathBuf {
        self.runtime.join("ports")
    }
    pub fn settings(&self) -> PathBuf {
        self.config.join("settings.json")
    }
    pub fn library(&self) -> PathBuf {
        self.data.join("library.json")
    }
    pub fn credentials(&self) -> PathBuf {
        self.data.join("credentials.json")
    }
}

/// The XDG specification says relative values must be ignored.
fn absolute(var: &str) -> Option<PathBuf> {
    env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
}

fn home() -> io::Result<PathBuf> {
    absolute("HOME").ok_or_else(|| io::Error::other("HOME is not set"))
}

pub fn runtime_dir() -> io::Result<PathBuf> {
    absolute("UNLOCKD_RUNTIME_DIR")
        .or_else(|| absolute("XDG_RUNTIME_DIR").map(|p| p.join("unlockd")))
        .ok_or_else(|| io::Error::other("neither UNLOCKD_RUNTIME_DIR nor XDG_RUNTIME_DIR is set"))
}

pub fn config_home() -> io::Result<PathBuf> {
    match absolute("XDG_CONFIG_HOME") {
        Some(p) => Ok(p),
        None => Ok(home()?.join(".config")),
    }
}

pub fn data_home() -> io::Result<PathBuf> {
    match absolute("XDG_DATA_HOME") {
        Some(p) => Ok(p),
        None => Ok(home()?.join(".local/share")),
    }
}

/// Where Quiver keeps its data, native install first, then Flatpak.
pub fn quiver_candidates() -> Vec<PathBuf> {
    let mut found = Vec::new();
    if let Ok(p) = data_home() {
        found.push(p.join("com.quiverlauncher.app"));
    }
    if let Ok(p) = home() {
        found
            .push(p.join(".var/app/com.quiverlauncher.QuiverLauncher/data/com.quiverlauncher.app"));
    }
    found
}

/// Creates a directory only its owner can enter, and refuses one that belongs to another user.
pub fn private_dir(path: &Path) -> io::Result<()> {
    DirBuilder::new().recursive(true).mode(0o700).create(path)?;
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_dir() || meta.uid() != rustix::process::geteuid().as_raw() {
        return Err(io::Error::other(format!(
            "{} is not a directory owned by the current user",
            path.display()
        )));
    }
    if meta.mode() & 0o077 != 0 {
        fs::set_permissions(path, Permissions::from_mode(0o700))?;
    }
    Ok(())
}

/// Finds a program in `PATH`.
pub fn which(name: &str) -> Option<PathBuf> {
    let path: OsString = env::var_os("PATH")?;
    env::split_paths(&path)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|p| is_executable(p))
}

pub fn is_executable(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|m| m.is_file() && m.mode() & 0o111 != 0)
}
