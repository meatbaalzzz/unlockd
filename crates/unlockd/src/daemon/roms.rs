//! Identifying ROMs, which needs the disk and the network.

use std::cell::Cell;
use std::path::{Path, PathBuf};

use unlockd_engine::PortInfo;
use unlockd_types::{RaGame, Rom, RomStatus};

use super::App;
use crate::error::{ApiError, ApiResult, Code};
use crate::library::{PortKey, StoredGame};
use crate::process::{contain, lock, spawn_thread};
use crate::{consoles, log};

pub(super) struct Checked {
    rom: Rom,
    console: Option<u32>,
    /// `Ok(None)`: RetroAchievements answered and does not know the ROM.
    pub(super) ra_id: ApiResult<Option<u32>>,
}

impl Checked {
    pub(super) fn apply(self, g: &mut StoredGame) {
        if g.console.is_none() {
            g.console = self.console.and_then(consoles::by_id);
        }
        match self.ra_id {
            Ok(Some(id)) if g.ra.as_ref().is_none_or(|r| r.game_id != id) => {
                g.ra = Some(RaGame {
                    game_id: id,
                    title: g.name.clone(),
                    icon_url: None,
                });
            }
            Ok(None) => g.ra = None,
            _ => {}
        }
        g.rom = Some(self.rom);
    }
}

impl App {
    /// Hashes a ROM if needed and asks RetroAchievements about it. Reads the whole file and
    /// uses the network.
    pub(super) fn check_rom(&self, console: Option<u32>, rom: Rom) -> Checked {
        self.check_rom_with(console, rom, |hash| self.resolve(hash))
    }

    fn resolve(&self, hash: &str) -> ApiResult<Option<u32>> {
        Ok(self.engine()?.resolve_hash(hash)?)
    }

    fn check_rom_with(
        &self,
        console: Option<u32>,
        mut rom: Rom,
        resolve: impl Fn(&str) -> ApiResult<Option<u32>>,
    ) -> Checked {
        let path = PathBuf::from(&rom.path);
        let console = console
            .filter(|c| *c != 0)
            .or_else(|| unlockd_engine::guess_console(&path));
        let mut ra_id = Err(ApiError::unsupported("the console of this ROM is unknown"));
        if rom.hash.is_none()
            && let Some(c) = console
        {
            match unlockd_engine::hash_rom(c, &path) {
                Ok(h) => rom.hash = Some(h),
                Err(e) => ra_id = Err(e.into()),
            }
        }
        if let Some(hash) = &rom.hash {
            ra_id = resolve(hash);
        }
        rom.status = match &ra_id {
            Ok(Some(_)) => RomStatus::Matched,
            Ok(None) => RomStatus::Unmatched,
            Err(_) => RomStatus::Unverified,
        };
        Checked {
            rom,
            console,
            ra_id,
        }
    }

    /// Checks unverified ROMs in the background. The thread ends when there are none left.
    pub(super) fn check_roms(&self) {
        {
            let mut c = lock(&self.checker);
            if c.running {
                c.again = true;
                return;
            }
            c.running = true;
        }
        let Some(app) = self.this.upgrade() else {
            return;
        };
        if let Err(e) = spawn_thread("roms", move || app.run_checker()) {
            lock(&self.checker).running = false;
            log!("warning: cannot check ROMs: {e}");
        }
    }

    fn run_checker(&self) {
        loop {
            let pending: Vec<StoredGame> = lock(&self.state)
                .library
                .games
                .iter()
                .filter(|g| {
                    let rom = g.rom.as_ref();
                    rom.is_some_and(|r| r.status == RomStatus::Unverified)
                        && g.console.as_ref().and_then(consoles::has_sets) != Some(false)
                })
                .cloned()
                .collect();
            let offline = Cell::new(false);
            let resolve = |hash: &str| {
                if offline.get() {
                    return Err(ApiError::new(Code::Network, "offline"));
                }
                let answer = self.resolve(hash);
                offline.set(matches!(&answer, Err(e) if e.code == Code::Network));
                answer
            };
            for game in pending {
                let Some(rom) = game.rom.filter(|r| Path::new(&r.path).is_file()) else {
                    continue;
                };
                let path = rom.path.clone();
                let console = game.console.map(|c| c.id);
                let Some(checked) = contain(|| self.check_rom_with(console, rom, resolve)) else {
                    continue;
                };
                let mut st = lock(&self.state);
                if let Some(g) = st.library.get_mut(&game.id)
                    // The user may have linked another file meanwhile.
                    && g.rom.as_ref().is_some_and(|r| r.path == path)
                {
                    let before = g.clone();
                    checked.apply(g);
                    if *g != before {
                        self.library_changed(&st);
                    }
                }
            }
            let mut c = lock(&self.checker);
            if !std::mem::take(&mut c.again) {
                c.running = false;
                return;
            }
        }
    }

    /// The engine asks this about ports that did not publish their ROM's hash.
    pub(super) fn hash_for_port(&self, port: &PortInfo) -> Option<String> {
        let (id, rom) = {
            let st = lock(&self.state);
            let key = PortKey {
                port_id: &port.port_id,
                port_name: &port.port_name,
                console_id: port.console_id,
                hash: None,
            };
            let game = st.match_port(&port.session_id, &key)?;
            (game.id.clone(), game.rom.clone()?)
        };
        if rom.hash.is_some() {
            return rom.hash;
        }
        let hash = unlockd_engine::hash_rom(port.console_id, Path::new(&rom.path)).ok()?;
        let mut st = lock(&self.state);
        if let Some(r) = st.library.get_mut(&id).and_then(|g| g.rom.as_mut())
            && r.path == rom.path
        {
            r.hash = Some(hash.clone());
            self.library_changed(&st);
        }
        Some(hash)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::unverified;
    use unlockd_types::Source;

    #[test]
    pub(super) fn a_checked_rom_updates_only_what_it_learned() {
        let mut g = StoredGame::new("Demo".into(), Source::Manual);
        let checked = |ra_id| Checked {
            rom: unverified("/rom"),
            console: Some(3),
            ra_id,
        };
        checked(Ok(Some(5))).apply(&mut g);
        assert_eq!(g.console.as_ref().unwrap().id, 3);
        assert_eq!(g.ra.as_ref().unwrap().title, "Demo");
        g.ra.as_mut().unwrap().title = "Official".into();
        checked(Ok(Some(5))).apply(&mut g);
        checked(Err(ApiError::unsupported("offline"))).apply(&mut g);
        assert_eq!(g.ra.as_ref().unwrap().title, "Official");
        checked(Ok(None)).apply(&mut g);
        assert_eq!(g.ra, None);
    }
}
