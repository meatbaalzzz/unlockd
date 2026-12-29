//! JSON files that survive crashes and are never thrown away when they cannot be read.

use std::fs::{self, File, OpenOptions, Permissions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

use rustix::fs::OFlags;
use serde::Serialize;
use serde::de::DeserializeOwned;
use zeroize::Zeroizing;

use crate::log;

/// Far above any real file, and low enough not to exhaust memory.
const MAX_SIZE: u64 = 32 << 20;

/// Reads a file, but not a pipe or a device, which could block forever or never end.
pub fn read_regular(path: &Path) -> io::Result<Vec<u8>> {
    let file = File::options()
        .read(true)
        // Opening a pipe would otherwise wait for a writer.
        .custom_flags(OFlags::NONBLOCK.bits() as i32)
        .open(path)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("not a regular file"));
    }
    let mut bytes = Vec::new();
    file.take(MAX_SIZE + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_SIZE {
        return Err(io::Error::other("the file is too large"));
    }
    Ok(bytes)
}

pub fn save<T: Serialize>(path: &Path, value: &T, mode: u32) -> io::Result<()> {
    let mut bytes = serde_json::to_vec_pretty(value)?;
    bytes.push(b'\n');
    // Keep symlinked files (dotfile managers) as symlinks.
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("path has no parent"))?;
    fs::create_dir_all(dir)?;

    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(mode)
            .open(&tmp)?;
        // `mode` is ignored when a stale temporary file already exists.
        file.set_permissions(Permissions::from_mode(mode))?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, &path)?;
        File::open(dir)?.sync_all()
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// Reads a file, or returns `None` if there is none. A file that does not parse is renamed
/// to `*.bak` and reported in the log and in `warnings`. Any other failure is an error, so that the caller never
/// overwrites data it could not read.
pub fn load<T: DeserializeOwned>(path: &Path, warnings: &mut Vec<String>) -> io::Result<Option<T>> {
    let bytes = match read_regular(path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            return Err(io::Error::new(
                e.kind(),
                format!("cannot read {}: {e}", path.display()),
            ));
        }
    };
    match serde_json::from_slice(&bytes) {
        Ok(v) => Ok(Some(v)),
        Err(e) => {
            let backup = free_backup_name(path);
            fs::rename(path, &backup)?;
            // Only the position: the text of a serde error can quote the file.
            log!(
                "warning: {} is damaged (line {}, column {}); it was kept as {}",
                path.display(),
                e.line(),
                e.column(),
                backup.display()
            );
            let name = |p: &Path| p.file_name().unwrap_or_default().display().to_string();
            warnings.push(format!(
                "{} was damaged, so Unlockd started a new one. The old file was kept as {}.",
                name(path),
                name(&backup)
            ));
            Ok(None)
        }
    }
}

/// Reads the saved login. A damaged one is deleted instead of set aside, because the copy
/// could still hold a working token.
pub fn load_secret<T: DeserializeOwned>(
    path: &Path,
    warnings: &mut Vec<String>,
) -> io::Result<Option<T>> {
    let bytes = match read_regular(path) {
        Ok(b) => Zeroizing::new(b),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Zeroizing::default(),
        Err(e) => {
            return Err(io::Error::new(
                e.kind(),
                format!("cannot read {}: {e}", path.display()),
            ));
        }
    };
    let report = |r: io::Result<()>| {
        if let Err(e) = r {
            log!("warning: cannot delete old copies of the login: {e}");
        }
    };
    if let Ok(v) = serde_json::from_slice(&bytes) {
        report(remove_leftovers(path));
        return Ok(Some(v));
    }
    if fs::symlink_metadata(path).is_ok() {
        log!("warning: {} is damaged and was deleted", path.display());
        warnings.push("The saved login was damaged and was deleted. Log in again.".into());
    }
    report(remove_secret(path));
    Ok(None)
}

/// Deletes a file, what a symlink in its place points to, and every copy [`save`] or an
/// older version may have left.
pub fn remove_secret(path: &Path) -> io::Result<()> {
    // First, so that a failure leaves the file and the logout can be tried again.
    remove_leftovers(path)?;
    if let Ok(real) = fs::canonicalize(path) {
        remove_if_present(&real)?;
    }
    remove_if_present(path)
}

fn remove_leftovers(path: &Path) -> io::Result<()> {
    let real = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    for p in [path, &real] {
        let (Some(dir), Some(name)) = (p.parent(), p.file_name()) else {
            continue;
        };
        let name = name.to_string_lossy();
        let entries = match fs::read_dir(dir) {
            Ok(e) => e,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        for entry in entries {
            let entry = entry?;
            let other = entry.file_name();
            let other = other.to_string_lossy();
            let backup = other.starts_with(&format!("{name}.")) && other.ends_with(".bak");
            let temporary = other.starts_with(&format!(".{name}.")) && other.ends_with(".tmp");
            if backup || temporary {
                remove_if_present(&entry.path())?;
            }
        }
    }
    Ok(())
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn free_backup_name(path: &Path) -> PathBuf {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    (0..)
        .map(|n| match n {
            0 => path.with_file_name(format!("{name}.bak")),
            n => path.with_file_name(format!("{name}.{n}.bak")),
        })
        .find(|p| fs::symlink_metadata(p).is_err())
        .expect("an unbounded range has a free name")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::test_dir;

    #[test]
    fn saves_with_the_requested_mode_and_leaves_no_temporary_file() {
        let dir = test_dir("store-mode");
        let path = dir.join("sub/credentials.json");
        save(&path, &vec![1, 2], 0o600).unwrap();
        save(&path, &vec![3], 0o600).unwrap();
        assert_eq!(
            load::<Vec<u8>>(&path, &mut Vec::new()).unwrap(),
            Some(vec![3])
        );
        let mode = fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn a_damaged_file_is_kept_and_earlier_backups_survive() {
        let dir = test_dir("store-bak");
        let path = dir.join("library.json");
        for text in ["{one", "{two"] {
            fs::write(&path, text).unwrap();
            assert_eq!(load::<Vec<u8>>(&path, &mut Vec::new()).unwrap(), None);
        }
        assert!(!path.exists());
        let read = |n: &str| fs::read_to_string(dir.join(n)).unwrap();
        assert_eq!(read("library.json.bak"), "{one");
        assert_eq!(read("library.json.1.bak"), "{two");
    }

    #[test]
    fn pipes_devices_and_huge_files_are_refused() {
        let dir = test_dir("store-pipe");
        let pipe = dir.join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.unwrap().success());
        assert!(read_regular(&pipe).is_err());
        assert!(read_regular(Path::new("/dev/zero")).is_err());
        let huge = dir.join("huge");
        File::create(&huge).unwrap().set_len(MAX_SIZE + 1).unwrap();
        assert!(read_regular(&huge).is_err());
    }

    #[test]
    fn deleting_a_secret_deletes_every_copy() {
        let dir = test_dir("store-secret");
        let path = dir.join("credentials.json");
        let copies = [
            "real.json",
            "credentials.json.bak",
            "credentials.json.1.bak",
            ".credentials.json.42.tmp",
            ".real.json.42.tmp",
        ];
        for f in copies {
            fs::write(dir.join(f), "token").unwrap();
        }
        fs::write(dir.join("library.json.bak"), "games").unwrap();
        std::os::unix::fs::symlink(dir.join("real.json"), &path).unwrap();
        remove_secret(&path).unwrap();
        let left: Vec<_> = fs::read_dir(&*dir)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left, ["library.json.bak"]);
        remove_secret(&path).unwrap();
    }

    #[test]
    fn a_symlinked_file_stays_a_symlink() {
        let dir = test_dir("store-link");
        let real = dir.join("real.json");
        let link = dir.join("settings.json");
        fs::write(&real, "[]").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        save(&link, &vec![7], 0o644).unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        assert_eq!(
            load::<Vec<u8>>(&real, &mut Vec::new()).unwrap(),
            Some(vec![7])
        );
    }

    #[test]
    fn an_unreadable_file_is_an_error_not_an_empty_value() {
        let dir = test_dir("store-dir");
        assert!(load::<Vec<u8>>(&dir, &mut Vec::new()).is_err());
    }
}
