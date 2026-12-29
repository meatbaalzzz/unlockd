//! Importing from Quiver and following its changes.

use std::path::PathBuf;

use serde::Deserialize;
use serde_json::{Value, json};
use unlockd_types::Game;

use super::App;
use crate::error::{ApiError, ApiResult};
use crate::paths::quiver_candidates;
use crate::process::{contain, lock};
use crate::quiver;

#[derive(Deserialize)]
pub(super) struct DetectParams {
    path: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct ImportParams {
    ids: Vec<String>,
}

impl App {
    fn quiver_dir(&self) -> Option<PathBuf> {
        let chosen = lock(&self.state).settings.quiver.path.clone();
        match chosen {
            Some(p) => Some(PathBuf::from(p)).filter(|p| quiver::is_data_dir(p)),
            None => quiver_candidates()
                .into_iter()
                .find(|p| quiver::is_data_dir(p)),
        }
    }

    pub(super) fn detect_quiver(&self, p: DetectParams) -> Value {
        let dir = match p.path {
            Some(path) => Some(PathBuf::from(path)).filter(|p| quiver::is_data_dir(p)),
            None => self.quiver_dir(),
        };
        let games: Vec<_> = dir.as_deref().map(quiver::read).unwrap_or_default();
        let st = lock(&self.state);
        let games: Vec<_> = games
            .into_iter()
            .map(|e| {
                let added = st.library.has_quiver(&e.id);
                e.view(added)
            })
            .collect();
        json!({"found": dir.is_some(), "path": dir, "games": games})
    }

    pub(super) fn import_quiver(&self, p: ImportParams) -> ApiResult<Vec<Game>> {
        let dir = self
            .quiver_dir()
            .ok_or_else(|| ApiError::not_found("Quiver was not found on this computer"))?;
        let all = quiver::read(&dir);
        let games = {
            let mut st = lock(&self.state);
            let ids = self.change_library(&mut st, |l| Ok(l.import_quiver(&all, &p.ids)))?;
            ids.iter().filter_map(|id| st.game(id).ok()).collect()
        };
        self.watch_quiver();
        self.check_roms();
        Ok(games)
    }

    pub(super) fn sync_quiver(&self) {
        if !lock(&self.state).settings.quiver.auto_sync {
            return;
        }
        let Some(dir) = self.quiver_dir() else { return };
        let Some(all) = contain(|| quiver::read(&dir)) else {
            return;
        };
        let mut st = lock(&self.state);
        if st.library.sync_quiver(&all) {
            self.library_changed(&st);
            drop(st);
            self.check_roms();
        }
    }

    pub(super) fn watch_quiver(&self) {
        let on = lock(&self.state).settings.quiver.auto_sync;
        if let Some(w) = self.watcher.get() {
            w.set(if on { self.quiver_dir() } else { None });
        }
    }
}
