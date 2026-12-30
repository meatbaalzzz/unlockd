//! The main window. Closing it ends this process; the daemon goes on.

use std::process::{Command, Stdio};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::webview::Color;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

use crate::daemon::{self, Failure, Starting};
use crate::ipc::{ApiError, Link, Notice, Reply, socket_path};

/// Every method of docs/IPC.md. `events.subscribe` is missing because `ipc` does it.
const METHODS: &[&str] = &[
    "daemon.status",
    "daemon.shutdown",
    "account.login",
    "account.logout",
    "account.set_web_key",
    "profile.get",
    "profile.games",
    "profile.unlocks",
    "ra.set",
    "achievement.detail",
    "achievement.recent",
    "achievement.comments",
    "ra.comments",
    "ra.masters",
    "achievement.week",
    "library.list",
    "library.add",
    "library.link_rom",
    "library.remove",
    "library.launch",
    "game.achievements",
    "quiver.detect",
    "quiver.import",
    "settings.get",
    "settings.set",
    "overlay.preview",
    "overlay.preview_challenge",
    "autostart.get",
    "autostart.set",
];

const PROJECT: &str = "/meatbaalzzz/unlockd";

/// What the page knows about the daemon, sent as the `connection` event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
enum Connection {
    Starting,
    Up,
    /// It was running and went away.
    Stopped,
    Missing,
    Broken {
        detail: String,
    },
}

struct Shell {
    link: Link,
    daemon: Mutex<Attempt>,
    connection: Mutex<Connection>,
}

enum Attempt {
    /// The next time nobody answers, start one.
    Allowed,
    Starting(Starting),
    /// Tried, or not wanted. Only the user can ask again.
    Done,
}

impl Shell {
    fn set(&self, app: &AppHandle, next: Connection) {
        let mut now = self
            .connection
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if *now != next {
            *now = next;
            let _ = app.emit("connection", &*now);
        }
    }

    fn notice(&self, app: &AppHandle, notice: Notice) {
        let mut attempt = self.daemon.lock().unwrap_or_else(PoisonError::into_inner);
        match notice {
            Notice::Event(message) => {
                let _ = app.emit("daemon", message);
            }
            Notice::Up => {
                *attempt = Attempt::Done;
                self.set(app, Connection::Up);
            }
            // The user may have stopped it on purpose, so do not start it behind their back.
            Notice::Down { connected: true } => self.set(app, Connection::Stopped),
            Notice::Down { connected: false } => {
                let failure = match &*attempt {
                    Attempt::Allowed => match daemon::start() {
                        Ok(starting) => {
                            *attempt = Attempt::Starting(starting);
                            None
                        }
                        Err(failure) => Some(failure),
                    },
                    Attempt::Starting(starting) => starting.failure(),
                    Attempt::Done => return,
                };
                let Some(failure) = failure else {
                    return self.set(app, Connection::Starting);
                };
                *attempt = Attempt::Done;
                self.set(
                    app,
                    match failure {
                        Failure::Missing => Connection::Missing,
                        Failure::Broken(detail) => Connection::Broken { detail },
                    },
                );
            }
        }
    }
}

/// The page is listening. Also called after a reload, when the link already runs.
#[tauri::command]
fn connect(app: AppHandle, shell: State<Shell>) -> Connection {
    shell.link.run(move |notice| {
        app.state::<Shell>().notice(&app, notice);
    });
    shell
        .connection
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
}

/// The user asked for the daemon again.
#[tauri::command]
fn retry(app: AppHandle, shell: State<Shell>) {
    *shell.daemon.lock().unwrap_or_else(PoisonError::into_inner) = Attempt::Allowed;
    shell.set(&app, Connection::Starting);
    shell.link.kick();
}

#[tauri::command]
async fn rpc(app: AppHandle, method: String, params: Option<Value>) -> Reply {
    if !METHODS.contains(&method.as_str()) {
        return Err(ApiError::new("unsupported", "unknown method"));
    }
    let client = app.state::<Shell>().link.client.clone();
    tauri::async_runtime::spawn_blocking(move || client.call(&method, &params.unwrap_or_default()))
        .await
        .unwrap_or_else(|e| Err(ApiError::new("io", e.to_string())))
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Pick {
    File,
    Folder,
}

/// Shows the system's file picker. `None` means the user changed their mind.
#[tauri::command]
async fn pick(window: WebviewWindow, kind: Pick, title: String) -> Option<String> {
    let dialog = window.dialog().file().set_title(title).set_parent(&window);
    let picked = match kind {
        Pick::File => dialog.blocking_pick_file(),
        Pick::Folder => dialog.blocking_pick_folder(),
    };
    let path = picked?.into_path().ok()?;
    path.into_os_string().into_string().ok()
}

/// RetroAchievements and this project's own pages, nothing else.
fn may_open(link: &str) -> Option<String> {
    let url = url::Url::parse(link).ok()?;
    let plain = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none();
    let known = match url.host_str()? {
        "retroachievements.org" => true,
        "github.com" => url.path() == PROJECT || url.path().starts_with(&format!("{PROJECT}/")),
        _ => false,
    };
    (plain && known).then(|| url.into())
}

#[tauri::command]
fn open_link(url: &str) -> Result<(), ApiError> {
    let url = may_open(url).ok_or_else(|| ApiError::new("unsupported", "that link is not ours"))?;
    let mut child = Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| ApiError::new("io", format!("xdg-open: {e}")))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Through GTK: WebKit only lets pages copy under conditions that vary with its version.
#[tauri::command]
fn copy_text(app: AppHandle, text: String) -> Result<(), ApiError> {
    app.run_on_main_thread(move || {
        gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).set_text(&text);
    })
    .map_err(|e| ApiError::new("io", e.to_string()))
}

pub fn run() {
    let socket = socket_path().unwrap_or_else(|e| fail(&e));
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Shell {
            link: Link::new(socket),
            daemon: Mutex::new(Attempt::Allowed),
            connection: Mutex::new(Connection::Starting),
        })
        .invoke_handler(tauri::generate_handler![
            connect, retry, rpc, pick, open_link, copy_text
        ])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Unlockd")
                .inner_size(1280.0, 800.0)
                .min_inner_size(900.0, 600.0)
                // The page's own colour, so that opening does not flash.
                .background_color(Color(0x14, 0x16, 0x1b, 0xff))
                .on_navigation(|url| url.scheme() == "tauri" || cfg!(dev))
                .build()?;
            Ok(())
        })
        .run(crate::context())
        .unwrap_or_else(|e| fail(&e));
}

fn fail(e: &dyn std::fmt::Display) -> ! {
    eprintln!("unlockd-app: {e}");
    std::process::exit(1);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_lead_only_to_retroachievements_and_the_project() {
        for good in [
            "https://retroachievements.org/game/1",
            "https://retroachievements.org/achievement/9",
            "https://retroachievements.org/settings",
            "https://github.com/meatbaalzzz/unlockd",
            "https://github.com/meatbaalzzz/unlockd/blob/main/docs/CONTRACT.md",
        ] {
            assert_eq!(may_open(good).as_deref(), Some(good));
        }
        for bad in [
            "http://retroachievements.org/",
            "https://retroachievements.org.example.org/",
            "https://user@retroachievements.org/",
            "https://retroachievements.org:444/",
            "https://github.com/meatbaalzzz/unlockd-other",
            "https://github.com/meatbaalzzz/unlockd/../../someone/else",
            "https://github.com/",
            "file:///etc/passwd",
            "-h",
        ] {
            assert_eq!(may_open(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_allowlist_matches_the_protocol_document() {
        let doc = include_str!("../../../../docs/IPC.md");
        let table = doc.split("## Methods").nth(1).unwrap();
        let table = table.split("## Events").next().unwrap();
        let documented: Vec<&str> = table
            .lines()
            .filter_map(|l| l.strip_prefix("| `"))
            // `settings.get` / `settings.set` share a row.
            .flat_map(|l| l.split('|').next().unwrap_or_default().split('`'))
            // The last one is only for the overlay.
            .filter(|m| m.contains('.') && !["events.subscribe", "overlay.sounding"].contains(m))
            .collect();
        assert_eq!(documented, METHODS);
    }
}
