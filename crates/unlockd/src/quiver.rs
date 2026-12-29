//! Reads the library of Quiver Launcher. Strictly read-only, and only the four files named
//! below: Quiver also keeps account data in the same folder.
//!
//! The format is private to Quiver, so everything is looked up leniently: a field that is
//! missing or has another type loses that field, not the import.

use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use serde_json::Value;
use unlockd_types::{Art, Console, Kind, QuiverGame, Runner};

use crate::consoles;
use crate::paths::is_executable;
use crate::store::read_regular;

pub const FILES: [&str; 4] = [
    "library.json",
    "installs.json",
    "catalog.json",
    "apps-folder.json",
];

/// A century, in seconds. Anything above is damage.
const MAX_PLAY_TIME: u64 = 100 * 366 * 86_400;
/// The year 2100, in milliseconds.
const MAX_DATE: i64 = 4_102_444_800_000;

/// Raw `.bin` is left out: too many other files use it.
const ROM_EXTENSIONS: &[&str] = &[
    "sfc", "smc", "z64", "n64", "v64", "nes", "fds", "gb", "gbc", "gba", "nds", "dsi", "gen", "md",
    "smd", "32x", "sms", "gg", "pce", "sgx", "ngp", "ngc", "ws", "wsc", "vb", "lnx", "a26", "a78",
    "col", "int", "vec", "iso", "chd", "cue", "gcm", "rvz", "cso", "pbp",
];

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub project: Option<String>,
    pub kind: Kind,
    pub console: Option<Console>,
    pub art: Art,
    pub installed: bool,
    pub executable: Option<String>,
    pub runner: Runner,
    pub rom_path: Option<String>,
    /// Milliseconds since the Unix epoch.
    pub last_played: Option<i64>,
    /// Seconds.
    pub play_time: u64,
}

impl Entry {
    pub fn view(self, already_added: bool) -> QuiverGame {
        QuiverGame {
            id: self.id,
            name: self.name,
            project: self.project,
            kind: self.kind,
            console: self.console,
            installed: self.installed,
            rom_path: self.rom_path,
            art: self.art,
            already_added,
        }
    }
}

pub fn is_data_dir(dir: &Path) -> bool {
    ["library.json", "installs.json"]
        .iter()
        .any(|f| dir.join(f).is_file())
}

pub fn read(dir: &Path) -> Vec<Entry> {
    let [library, installs, catalog, apps] = FILES.map(|f| read_json(&dir.join(f)));
    let apps_dir = text(&apps, "path")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| dir.join("apps"));

    let mut ids: Vec<(&str, Option<&str>)> = Vec::new();
    for item in library.as_array().into_iter().flatten() {
        if let Some(id) = item.get("id").and_then(Value::as_str) {
            ids.push((id, item.get("slug").and_then(Value::as_str)));
        }
    }
    for id in installs.as_object().into_iter().flat_map(|o| o.keys()) {
        ids.push((id, None));
    }
    let mut seen = std::collections::HashSet::new();
    ids.retain(|(id, _)| !id.is_empty() && seen.insert(*id));

    ids.into_iter()
        .map(|(id, slug)| entry(id, slug, &installs[id], &catalog[id], &apps_dir))
        .collect()
}

fn read_json(path: &Path) -> Value {
    read_regular(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn entry(id: &str, slug: Option<&str>, install: &Value, info: &Value, apps_dir: &Path) -> Entry {
    let art = &info["libraryArt"];
    let web = |key| text(art, key).filter(|u| u.starts_with("https://"));
    let mut e = Entry {
        id: id.into(),
        name: text(info, "name")
            .or_else(|| text(install, "folder"))
            .unwrap_or_else(|| slug.unwrap_or(id).replace('-', " ")),
        project: text(info, "projectName"),
        kind: kind(info),
        console: text(&info["basedOn"], "console")
            .or_else(|| strings(&info["consoles"]).into_iter().next())
            .and_then(|c| consoles::by_name(&c)),
        art: Art {
            capsule: web("capsule"),
            hero: web("hero"),
            logo: web("logo"),
        },
        installed: install.is_object(),
        last_played: install["lastPlayed"]
            .as_f64()
            .map(|v| v as i64)
            .filter(|v| (1..=MAX_DATE).contains(v)),
        // Casting turns negative numbers into 0.
        play_time: install["playTime"]
            .as_f64()
            .map_or(0, |v| (v as u64).min(MAX_PLAY_TIME)),
        ..Default::default()
    };
    if !e.installed {
        return e;
    }
    let folder = text(install, "folder")
        .or_else(|| text(&info["launcher"], "folderName"))
        .and_then(|f| join_inside(apps_dir, &f));
    if let Some(folder) = &folder {
        let (executable, runner) = executable(folder, install, info);
        e.executable = executable.map(|p| p.to_string_lossy().into_owned());
        e.runner = runner;
    }
    e.rom_path =
        rom(folder.as_deref(), install, info, apps_dir).map(|p| p.to_string_lossy().into_owned());
    e
}

fn kind(info: &Value) -> Kind {
    let mut tags = strings(&info["tags"]);
    tags.extend(text(info, "projectType"));
    let has = |t: &str| tags.iter().any(|x| x.eq_ignore_ascii_case(t));
    if has("recomp") {
        Kind::Recomp
    } else if has("decomp") {
        Kind::Decomp
    } else if has("port") {
        Kind::Port
    } else {
        Kind::Unknown
    }
}

fn executable(folder: &Path, install: &Value, info: &Value) -> (Option<PathBuf>, Runner) {
    let listed = strings(&install["executables"])
        .iter()
        .filter_map(|x| join_inside(folder, x))
        .find(|p| p.is_file());
    let wine = install["wine"].as_bool().unwrap_or(false);
    if let Some(p) = listed {
        let windows = has_extension(&p, &["exe", "bat", "msi"]);
        let runner = if wine || windows {
            Runner::Proton
        } else {
            Runner::Native
        };
        return (Some(p), runner);
    }
    if wine {
        return (None, Runner::Proton);
    }

    // Quiver leaves the list empty for native builds and looks in the folder, so do the same.
    let programs: Vec<PathBuf> = files_in(folder)
        .into_iter()
        .filter(|p| is_executable(p) && is_elf(p) && !name_of(p).contains(".so"))
        .collect();
    let preferred = strings(&info["launcher"]["preferredExecutables"]["linux"]);
    let chosen = programs
        .iter()
        .find(|p| preferred.iter().any(|pat| glob(pat, &name_of(p))))
        .or_else(|| {
            // Helpers such as asset extractors ship next to the game and are much smaller.
            programs
                .iter()
                .max_by_key(|p| fs::metadata(p).map_or(0, |m| m.len()))
        });
    (chosen.cloned(), Runner::Native)
}

fn rom(folder: Option<&Path>, install: &Value, info: &Value, apps_dir: &Path) -> Option<PathBuf> {
    let copies = install["copies"].as_object();
    let copied = copies.into_iter().flat_map(|c| c.values()).find_map(|c| {
        ["placed", "path"]
            .iter()
            .filter_map(|k| text(c, k))
            .map(PathBuf::from)
            .find(|p| p.is_absolute() && p.is_file())
    });
    if copied.is_some() {
        return copied;
    }
    let folder = folder?;
    if let Some(p) = rom_from_text(folder, apps_dir) {
        return Some(p);
    }
    let setup = info["launcher"]["setupFiles"].as_array();
    let expected = setup
        .into_iter()
        .flatten()
        .filter_map(|f| join_inside(folder, &text(f, "destination")?))
        .find(|p| p.is_file() && has_extension(p, ROM_EXTENSIONS));
    if expected.is_some() {
        return expected;
    }
    let mut roms = files_in(folder)
        .into_iter()
        .filter(|p| has_extension(p, ROM_EXTENSIONS));
    let first = roms.next()?;
    roms.next().is_none().then_some(first)
}

/// Some ports store the chosen ROM in `rompath.txt`. Under Proton that is a Windows path
/// whose drive letter means nothing here, so look for its tail near the game instead.
fn rom_from_text(folder: &Path, apps_dir: &Path) -> Option<PathBuf> {
    let content = String::from_utf8(read_regular(&folder.join("rompath.txt")).ok()?).ok()?;
    let line = content
        .trim_start_matches('\u{feff}')
        .lines()
        .map(|l| l.trim().trim_matches('"'))
        .find(|l| !l.is_empty())?;

    let is_drive =
        line.as_bytes().get(1) == Some(&b':') && line.as_bytes()[0].is_ascii_alphabetic();
    if !is_drive {
        let p = match line.starts_with('/') {
            true => PathBuf::from(line),
            false => join_inside(folder, &line.replace('\\', "/"))?,
        };
        return p.is_file().then_some(p);
    }
    let tail = line[2..].replace('\\', "/");
    let tail = tail.trim_start_matches('/');
    if line.starts_with(['z', 'Z']) {
        // Wine maps Z: to the root of the file system.
        let p = Path::new("/").join(tail);
        if p.is_file() {
            return Some(p);
        }
    }
    let parts: Vec<&str> = tail.split('/').collect();
    let bases = [Some(folder), Some(apps_dir), apps_dir.parent()];
    (0..parts.len())
        .flat_map(|i| {
            let suffix = parts[i..].join("/");
            bases
                .into_iter()
                .flatten()
                .filter_map(move |b| join_inside(b, &suffix))
        })
        .find(|p| p.is_file())
}

/// Joins a relative path without letting it leave `base`.
fn join_inside(base: &Path, relative: &str) -> Option<PathBuf> {
    let relative = Path::new(relative);
    let plain = relative
        .components()
        .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    (plain && !relative.as_os_str().is_empty()).then(|| base.join(relative))
}

fn files_in(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<_> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    files.sort();
    files
}

fn is_elf(path: &Path) -> bool {
    let mut magic = [0; 4];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut magic))
        .is_ok_and(|()| &magic == b"\x7fELF")
}

fn has_extension(path: &Path, list: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| list.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase()
}

/// Matches `*` only, ignoring case.
fn glob(pattern: &str, name: &str) -> bool {
    let (pattern, name) = (pattern.to_lowercase(), name.to_lowercase());
    let Some((first, rest)) = pattern.split_once('*') else {
        return pattern == name;
    };
    let Some(mut left) = name.strip_prefix(first) else {
        return false;
    };
    let mut parts: Vec<&str> = rest.split('*').collect();
    let last = parts.pop().unwrap_or_default();
    for part in parts {
        match left.find(part) {
            Some(at) => left = &left[at + part.len()..],
            None => return false,
        }
    }
    left.ends_with(last)
}

fn text(v: &Value, key: &str) -> Option<String> {
    let s = v.get(key)?.as_str()?.trim();
    (!s.is_empty()).then(|| s.to_string())
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(String::from)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::{TestDir, test_dir};
    use serde_json::json;
    use std::os::unix::fs::PermissionsExt;

    struct Fixture {
        dir: TestDir,
        installs: Value,
        catalog: Value,
    }

    impl Fixture {
        fn new(name: &str) -> Self {
            let dir = test_dir(name);
            fs::create_dir_all(dir.join("Games")).unwrap();
            let apps = json!({"path": dir.join("Games")});
            fs::write(dir.join("apps-folder.json"), apps.to_string()).unwrap();
            Self {
                dir,
                installs: json!({}),
                catalog: json!({}),
            }
        }

        fn file(&self, path: &str, content: &[u8], mode: u32) -> PathBuf {
            let p = self.dir.join("Games").join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(&p, content).unwrap();
            fs::set_permissions(&p, fs::Permissions::from_mode(mode)).unwrap();
            p
        }

        fn read(&self) -> Vec<Entry> {
            fs::write(self.dir.join("installs.json"), self.installs.to_string()).unwrap();
            fs::write(self.dir.join("catalog.json"), self.catalog.to_string()).unwrap();
            super::read(&self.dir)
        }

        fn only(&self) -> Entry {
            let mut all = self.read();
            assert_eq!(all.len(), 1);
            all.remove(0)
        }
    }

    fn s(p: PathBuf) -> Option<String> {
        Some(p.to_str().unwrap().into())
    }

    #[test]
    fn reads_a_complete_entry() {
        let mut f = Fixture::new("quiver-full");
        let library = json!([{"id": "g1", "slug": "demo-quest", "addedAt": 1}, {"id": "g2", "slug": "other-game"}]);
        fs::write(f.dir.join("library.json"), library.to_string()).unwrap();
        f.catalog = json!({"g1": {
            "name": "Demo Quest", "projectName": "Demo Recomp", "projectType": "port",
            "tags": ["recomp", "widescreen"], "consoles": ["snes"], "basedOn": {"console": "snes"},
            "libraryArt": {"capsule": "https://example.org/c.png", "hero": "file:///etc/passwd", "logo": 3}
        }});
        f.installs = json!({"g1": {
            "folder": "Demo", "executables": ["demo.exe"], "wine": true,
            "lastPlayed": 1_700_000_000_000_i64, "playTime": 90, "version": "v1"
        }});
        let exe = f.file("Demo/demo.exe", b"MZ", 0o644);
        let all = f.read();
        assert_eq!(all.len(), 2);
        let g = &all[0];
        assert_eq!(g.name, "Demo Quest");
        assert_eq!(g.project.as_deref(), Some("Demo Recomp"));
        assert_eq!(g.kind, Kind::Recomp);
        assert_eq!(g.console.as_ref().unwrap().id, 3);
        assert_eq!(g.art.capsule.as_deref(), Some("https://example.org/c.png"));
        assert_eq!((&g.art.hero, &g.art.logo), (&None, &None));
        assert_eq!((&g.executable, g.runner), (&s(exe), Runner::Proton));
        assert_eq!((g.last_played, g.play_time), (Some(1_700_000_000_000), 90));
        assert_eq!(
            (all[1].name.as_str(), all[1].installed),
            ("other game", false)
        );
    }

    #[test]
    fn damaged_or_odd_data_only_loses_what_is_damaged() {
        let mut f = Fixture::new("quiver-odd");
        fs::write(f.dir.join("library.json"), "{not json").unwrap();
        f.catalog = json!({"a": "text", "b": {"name": 5, "tags": "recomp", "consoles": {}}});
        f.installs = json!({
            "a": {"folder": 7, "executables": "x", "copies": [1], "playTime": "long", "lastPlayed": null},
            "b": {"folder": "../../etc", "executables": ["/bin/sh", "../x"]},
            "": {}
        });
        let all = f.read();
        assert_eq!(all.len(), 2);
        assert!(all.iter().all(|e| e.installed && e.executable.is_none()));
        fs::remove_file(f.dir.join("catalog.json")).unwrap();
        fs::remove_file(f.dir.join("installs.json")).unwrap();
        assert!(super::read(&f.dir).is_empty());
    }

    #[test]
    fn absurd_times_are_clamped() {
        let mut f = Fixture::new("quiver-times");
        let mut read = |time: f64, date: f64| {
            f.installs = json!({"g": {"playTime": time, "lastPlayed": date}});
            let e = f.only();
            (e.play_time, e.last_played)
        };
        assert_eq!(read(1e300, -1e300), (MAX_PLAY_TIME, None));
        assert_eq!(read(-5.0, 1e300), (0, None));
        assert_eq!(read(60.5, 1e12), (60, Some(1_000_000_000_000)));
    }

    #[test]
    fn a_pipe_in_place_of_a_file_does_not_block() {
        let mut f = Fixture::new("quiver-pipe");
        f.installs = json!({"g": {"folder": "Demo"}});
        f.file("Demo/x", b"", 0o644);
        assert_eq!(f.only().name, "Demo");
        for p in ["library.json", "Games/Demo/rompath.txt"] {
            let made = std::process::Command::new("mkfifo")
                .arg(f.dir.join(p))
                .status();
            assert!(made.unwrap().success());
        }
        assert_eq!(f.only().rom_path, None);
    }

    #[test]
    fn roms_are_found_in_the_documented_order() {
        let mut f = Fixture::new("quiver-roms");
        let install = |copies: Value| json!({"g": {"folder": "Demo", "copies": copies}});
        f.installs = install(json!({}));
        assert_eq!(f.only().rom_path, None);

        let single = f.file("Demo/base.sfc", b"rom", 0o644);
        assert_eq!(f.only().rom_path, s(single.clone()));
        f.file("Demo/second.smc", b"rom", 0o644);
        assert_eq!(f.only().rom_path, None, "two candidates are ambiguous");
        f.catalog = json!({"g": {"launcher": {"setupFiles": [{"destination": "base.sfc"}]}}});
        assert_eq!(f.only().rom_path, s(single));

        let named = f.file("Elsewhere/named.sfc", b"rom", 0o644);
        f.file(
            "Demo/rompath.txt",
            named.to_str().unwrap().as_bytes(),
            0o644,
        );
        assert_eq!(f.only().rom_path, s(named));

        let source = f.file("Elsewhere/source.sfc", b"rom", 0o644);
        let missing = f.dir.join("gone.sfc");
        f.installs = install(json!({"rom": {"placed": missing, "path": source}}));
        assert_eq!(f.only().rom_path, s(source.clone()));
        let placed = f.file("Demo/placed.sfc", b"rom", 0o644);
        f.installs = install(json!({"rom": {"placed": placed, "path": source}}));
        assert_eq!(f.only().rom_path, s(placed));
    }

    #[test]
    fn a_windows_rompath_is_resolved_next_to_the_game() {
        let mut f = Fixture::new("quiver-winpath");
        f.installs = json!({"g": {"folder": "Demo"}});
        let rom = f.file("Demo/My Game (USA).sfc", b"rom", 0o644);
        f.file("Demo/decoy.sfc", b"rom", 0o644);
        f.file(
            "Demo/rompath.txt",
            b"D:\\Games\\Demo\\My Game (USA).sfc\r\n",
            0o644,
        );
        assert_eq!(f.only().rom_path, s(rom));
        f.file("Demo/rompath.txt", b"D:\\..\\..\\etc\\passwd", 0o644);
        assert_eq!(f.only().rom_path, None);
        f.file("Demo/rompath.txt", b"\xff\xfe", 0o644);
        assert_eq!(f.only().rom_path, None);
    }

    #[test]
    fn native_programs_are_found_when_quiver_lists_none() {
        let mut f = Fixture::new("quiver-exe");
        f.installs = json!({"g": {"folder": "Demo", "executables": []}});
        f.file("Demo/readme", b"text", 0o755);
        f.file("Demo/libfoo.so.1", b"\x7fELF----------------", 0o755);
        f.file("Demo/data", b"\x7fELF----------------", 0o644);
        assert_eq!(f.only().executable, None);
        let tool = f.file("Demo/asset_builder", b"\x7fELF", 0o755);
        let game = f.file("Demo/demo_pc", b"\x7fELF-----", 0o755);
        assert_eq!(f.only().executable, s(game));
        assert_eq!(f.only().runner, Runner::Native);
        f.catalog = json!({"g": {"launcher": {"preferredExecutables": {"linux": ["Asset*"]}}}});
        assert_eq!(f.only().executable, s(tool));
    }

    #[test]
    fn globs() {
        assert!(glob("Game-*-x86_64.AppImage", "game-1.2-x86_64.appimage"));
        assert!(glob("a*b*c", "aXbYc"));
        assert!(glob("same", "same") && glob("*", ""));
        assert!(!glob("a*b*c", "acb") && !glob("ab*b", "ab") && !glob("a", "ab"));
    }
}
