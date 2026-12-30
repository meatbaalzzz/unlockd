//! The user's games, as stored in `library.json`.

use std::collections::BTreeSet;
use std::path::Path;

use serde::{Deserialize, Serialize};
use unlockd_types::{Art, Console, Game, Kind, RaGame, Rom, RomStatus, Runner, Source, Support};

use crate::consoles::{self, squash};
use crate::quiver;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredGame {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub project: Option<String>,
    #[serde(default)]
    pub kind: Kind,
    #[serde(default)]
    pub console: Option<Console>,
    pub source: Source,
    #[serde(default)]
    pub quiver_id: Option<String>,
    /// Set the first time a port connects, so it also means "this port works".
    #[serde(default)]
    pub port_id: Option<String>,
    #[serde(default)]
    pub executable: Option<String>,
    #[serde(default)]
    pub runner: Runner,
    #[serde(default)]
    pub rom: Option<Rom>,
    #[serde(default)]
    pub ra: Option<RaGame>,
    #[serde(default)]
    pub art: Art,
    #[serde(default)]
    pub last_played: Option<i64>,
    #[serde(default)]
    pub play_time: u64,
}

impl StoredGame {
    pub fn new(name: String, source: Source) -> Self {
        Self {
            id: new_id(),
            name,
            project: None,
            kind: Kind::Unknown,
            console: None,
            source,
            quiver_id: None,
            port_id: None,
            executable: None,
            runner: Runner::Native,
            rom: None,
            ra: None,
            art: Art::default(),
            last_played: None,
            play_time: 0,
        }
    }

    pub fn view(&self, live: bool) -> Game {
        let mut rom = self.rom.clone();
        if let Some(r) = &mut rom
            && !Path::new(&r.path).exists()
        {
            // Not stored: the drive may simply be unplugged.
            r.status = RomStatus::Missing;
        }
        Game {
            id: self.id.clone(),
            name: self.name.clone(),
            project: self.project.clone(),
            kind: self.kind,
            console: self.console.clone(),
            source: self.source,
            port_id: self.port_id.clone(),
            executable: self.executable.clone(),
            runner: self.runner,
            rom,
            ra: self.ra.clone(),
            support: self.support(live),
            art: self.art.clone(),
            last_played: self.last_played,
            play_time: self.play_time,
        }
    }

    fn support(&self, live: bool) -> Support {
        if live {
            return Support::Live;
        }
        if self.port_id.is_some() {
            return Support::Ready;
        }
        match self.console.as_ref().and_then(consoles::has_sets) {
            Some(true) => Support::Waiting,
            Some(false) => Support::Unsupported,
            None => Support::Unknown,
        }
    }

    fn hash(&self) -> Option<&str> {
        self.rom.as_ref()?.hash.as_deref()
    }

    /// True if the port may belong to this game, going by what is already recorded.
    pub fn accepts(&self, port: &PortKey) -> bool {
        self.port_id.as_deref().is_none_or(|id| id == port.port_id)
    }

    fn is_named(&self, port: &PortKey) -> bool {
        let names = [Some(self.name.as_str()), self.project.as_deref()];
        let mut names = names.into_iter().flatten().map(squash);
        let (a, b) = (squash(port.port_name), squash(port.port_id));
        let same_console = self
            .console
            .as_ref()
            .is_none_or(|c| c.id == port.console_id);
        same_console && names.any(|n| !n.is_empty() && (n == a || n == b))
    }
}

pub struct PortKey<'a> {
    pub port_id: &'a str,
    pub port_name: &'a str,
    pub console_id: u32,
    pub hash: Option<&'a str>,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Library {
    #[serde(default)]
    pub games: Vec<StoredGame>,
    /// Quiver games the user has already accepted, skipped or removed. `None` until the first
    /// import, and until then nothing is added behind the user's back.
    #[serde(default)]
    quiver_seen: Option<BTreeSet<String>>,
}

impl Library {
    pub fn get(&self, id: &str) -> Option<&StoredGame> {
        self.games.iter().find(|g| g.id == id)
    }

    pub fn get_mut(&mut self, id: &str) -> Option<&mut StoredGame> {
        self.games.iter_mut().find(|g| g.id == id)
    }

    pub fn remove(&mut self, id: &str) -> Option<StoredGame> {
        let at = self.games.iter().position(|g| g.id == id)?;
        let game = self.games.remove(at);
        if let Some(q) = &game.quiver_id {
            self.quiver_seen.get_or_insert_default().insert(q.clone());
        }
        Some(game)
    }

    pub fn has_quiver(&self, quiver_id: &str) -> bool {
        self.games
            .iter()
            .any(|g| g.quiver_id.as_deref() == Some(quiver_id))
    }

    /// Finds the game a port belongs to: by ROM hash, then by a port seen before, then by
    /// name. An ambiguous answer is no answer.
    pub fn match_port(&self, port: &PortKey) -> Option<&StoredGame> {
        if let Some(hash) = port.hash {
            let same: Vec<_> = self
                .games
                .iter()
                .filter(|g| g.hash() == Some(hash) && g.accepts(port))
                .collect();
            // Several ports of one game share a ROM.
            let found = only(same.iter().filter(|g| g.port_id.is_some()))
                .or_else(|| only(same.iter()))
                .or_else(|| only(same.iter().filter(|g| g.is_named(port))));
            if let Some(g) = found {
                return Some(g);
            }
        }
        let known = |g: &&StoredGame| g.port_id.as_deref() == Some(port.port_id);
        self.games.iter().find(known).or_else(|| {
            only(self.games.iter().filter(|g| {
                // A different known ROM means a different game, whatever its name.
                let hash_agrees = match (g.hash(), port.hash) {
                    (Some(a), Some(b)) => a == b,
                    _ => true,
                };
                g.port_id.is_none() && hash_agrees && g.is_named(port)
            }))
        })
    }

    /// Adds the chosen games and remembers that the user passed on the other installed ones.
    pub fn import_quiver(&mut self, all: &[quiver::Entry], ids: &[String]) -> Vec<String> {
        let mut imported = Vec::new();
        for e in all.iter().filter(|e| ids.contains(&e.id)) {
            match self
                .games
                .iter()
                .find(|g| g.quiver_id.as_deref() == Some(&e.id))
            {
                Some(g) => imported.push(g.id.clone()),
                None => imported.push(self.add_quiver(e)),
            }
        }
        let seen = self.quiver_seen.get_or_insert_default();
        seen.extend(all.iter().filter(|e| e.installed).map(|e| e.id.clone()));
        imported
    }

    /// Refreshes imported games and adds new installs. Returns whether anything changed.
    pub fn sync_quiver(&mut self, all: &[quiver::Entry]) -> bool {
        let before = self.games.clone();
        for e in all {
            let game = self
                .games
                .iter_mut()
                .find(|g| g.quiver_id.as_deref() == Some(&e.id));
            match game {
                Some(g) => refresh(g, e),
                None => {
                    if let Some(seen) = &mut self.quiver_seen
                        && e.installed
                        && seen.insert(e.id.clone())
                    {
                        self.add_quiver(e);
                    }
                }
            }
        }
        self.games != before
    }

    fn add_quiver(&mut self, e: &quiver::Entry) -> String {
        let mut g = StoredGame::new(e.name.clone(), Source::Quiver);
        g.quiver_id = Some(e.id.clone());
        g.project = e.project.clone();
        g.kind = e.kind;
        g.console = e.console.clone();
        g.art = e.art.clone();
        refresh(&mut g, e);
        let id = g.id.clone();
        self.games.push(g);
        id
    }
}

fn refresh(g: &mut StoredGame, e: &quiver::Entry) {
    if e.executable.is_some() || !e.installed {
        g.executable = e.executable.clone();
        g.runner = e.runner;
    }
    // Both launchers may have timed the same session, so the times cannot be added up.
    g.play_time = g.play_time.max(e.play_time);
    g.last_played = g.last_played.max(e.last_played);
    let has_rom = g.rom.as_ref().is_some_and(|r| Path::new(&r.path).exists());
    if !has_rom && let Some(path) = &e.rom_path {
        g.rom = Some(unverified(path));
    }
}

pub fn unverified(path: &str) -> Rom {
    Rom {
        path: path.into(),
        hash: None,
        status: RomStatus::Unverified,
    }
}

fn only<T>(mut it: impl Iterator<Item = T>) -> Option<T> {
    let first = it.next()?;
    it.next().is_none().then_some(first)
}

fn new_id() -> String {
    let mut bytes = [0u8; 8];
    // Only fails on kernels without getrandom(2), which cannot run this program anyway.
    rustix::rand::getrandom(&mut bytes, rustix::rand::GetRandomFlags::empty())
        .expect("the kernel provides random numbers");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH: &str = "00000000000000000000000000000001";

    fn game(name: &str, console: u32) -> StoredGame {
        let mut g = StoredGame::new(name.into(), Source::Manual);
        g.console = consoles::by_id(console);
        g
    }

    fn with_hash(mut g: StoredGame, hash: &str) -> StoredGame {
        g.rom = Some(Rom {
            path: "/nowhere".into(),
            hash: Some(hash.into()),
            status: RomStatus::Matched,
        });
        g
    }

    fn port<'a>(port_id: &'a str, port_name: &'a str, hash: Option<&'a str>) -> PortKey<'a> {
        PortKey {
            port_id,
            port_name,
            console_id: 3,
            hash,
        }
    }

    fn library(games: Vec<StoredGame>) -> Library {
        Library {
            games,
            quiver_seen: None,
        }
    }

    fn entry(id: &str) -> quiver::Entry {
        quiver::Entry {
            id: id.into(),
            name: format!("Game {id}"),
            installed: true,
            ..Default::default()
        }
    }

    #[test]
    fn the_rom_hash_beats_a_remembered_port_and_the_name() {
        let mut remembered = game("Other", 3);
        remembered.port_id = Some("demo".into());
        let lib = library(vec![
            remembered,
            game("Demo", 3),
            with_hash(game("By hash", 3), HASH),
        ]);
        let found = |hash| lib.match_port(&port("demo", "Demo", hash)).unwrap();
        assert_eq!(found(Some(HASH)).name, "By hash");
        assert_eq!(found(None).name, "Other");
    }

    #[test]
    fn two_ports_of_the_same_rom_stay_apart() {
        let mut a = with_hash(game("Quest", 3), HASH);
        a.project = Some("Quest Recomp".into());
        a.port_id = Some("quest-recomp".into());
        let mut b = with_hash(game("Quest", 3), HASH);
        b.project = Some("Quest Plus".into());
        let c = with_hash(game("Quest", 3), HASH);
        let lib = library(vec![a, b, c]);
        let find = |id, name| {
            lib.match_port(&port(id, name, Some(HASH)))
                .and_then(|g| g.project.clone())
        };
        assert_eq!(find("quest-recomp", "x").as_deref(), Some("Quest Recomp"));
        assert_eq!(find("quest-plus", "x").as_deref(), Some("Quest Plus"));
        assert_eq!(find("quest-third", "x"), None);
    }

    #[test]
    fn names_only_match_when_unambiguous_and_on_the_same_console() {
        let find = |games: Vec<StoredGame>| {
            library(games)
                .match_port(&port("star-quest", "Star Quest!", None))
                .is_some()
        };
        assert!(find(vec![game("STAR QUEST", 3)]));
        assert!(!find(vec![game("Star Quest", 2)]));
        assert!(!find(vec![game("Star Quest 2", 3)]));
        assert!(!find(vec![game("Star Quest", 3), game("Star  Quest", 3)]));
        let mut other = game("Star Quest", 3);
        other.port_id = Some("another-port".into());
        assert!(!find(vec![other]));
    }

    #[test]
    fn a_different_known_rom_blocks_the_name_match() {
        let lib = library(vec![with_hash(game("Quest", 3), HASH)]);
        let other = "00000000000000000000000000000002";
        assert!(
            lib.match_port(&port("quest", "Quest", Some(other)))
                .is_none()
        );
        assert!(lib.match_port(&port("quest", "Quest", None)).is_some());
    }

    #[test]
    fn support_follows_the_documented_order() {
        let mut g = game("a", 22);
        assert_eq!(g.support(false), Support::Unsupported);
        assert_eq!(g.support(true), Support::Live);
        g.console = consoles::by_name("x360");
        assert_eq!(g.support(false), Support::Unsupported);
        for unknown in [None, consoles::by_name("made up")] {
            g.console = unknown;
            assert_eq!(g.support(false), Support::Unknown);
        }
        g.console = consoles::by_id(3);
        assert_eq!(g.support(false), Support::Waiting);
        g.port_id = Some("a".into());
        assert_eq!(g.support(false), Support::Ready);
    }

    #[test]
    fn nothing_is_synced_before_the_first_import() {
        let mut lib = Library::default();
        assert!(!lib.sync_quiver(&[entry("a")]));
        assert!(lib.games.is_empty());
    }

    #[test]
    fn sync_adds_new_installs_but_never_what_the_user_skipped_or_removed() {
        let mut lib = Library::default();
        let mut later = entry("later");
        later.installed = false;
        let first = [entry("a"), entry("skipped"), later];
        let ids = lib.import_quiver(&first, &["a".into()]);
        assert_eq!(ids.len(), 1);
        lib.remove(&ids[0]).unwrap();

        let second = [entry("a"), entry("skipped"), entry("later"), entry("new")];
        assert!(lib.sync_quiver(&second));
        let names: Vec<_> = lib.games.iter().map(|g| g.name.as_str()).collect();
        assert_eq!(names, ["Game later", "Game new"]);
        assert!(!lib.sync_quiver(&second));
        // Asking for it by hand still works, and only once.
        lib.import_quiver(&second, &["a".into()]);
        lib.import_quiver(&second, &["a".into()]);
        assert_eq!(lib.games.len(), 3);
    }

    #[test]
    fn sync_keeps_what_unlockd_knows_better() {
        let mut lib = Library::default();
        let mut e = entry("a");
        e.executable = Some("/games/a/run".into());
        e.play_time = 100;
        lib.import_quiver(std::slice::from_ref(&e), &["a".into()]);
        lib.games[0].play_time = 500;
        // The drive is not mounted.
        e.executable = None;
        lib.sync_quiver(&[e.clone()]);
        assert_eq!(lib.games[0].executable.as_deref(), Some("/games/a/run"));
        assert_eq!(lib.games[0].play_time, 500);
        e.installed = false;
        lib.sync_quiver(&[e]);
        assert_eq!(lib.games[0].executable, None);
    }
}
