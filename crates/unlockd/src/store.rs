//! JSON files that survive crashes and are never thrown away when they cannot be read.

use std::fs::{self, File, OpenOptions, Permissions};
use std::io::{self, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::log;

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
    let bytes = match fs::read(path) {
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
