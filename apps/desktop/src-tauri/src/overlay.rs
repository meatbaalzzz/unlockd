//! The overlay: a transparent layer over the game that shows toasts and is not there in
//! between. A second one, in its own corner, shows the challenges in progress; it is not
//! created until there is one. The daemon starts this process, and it ends when the daemon does.

use std::process::{ExitCode, exit};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde_json::{Value, json};
use tauri::webview::PlatformWebview;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use gtk::prelude::*;

use crate::ipc::{Link, Notice, socket_path};
use crate::layer::LayerShell;

/// Tells the daemon to use desktop notifications instead.
const NO_LAYER_SHELL: u8 = 3;
/// More than any toast needs at the largest scale. The page is trusted, but not that much.
const LARGEST: i32 = 1600;

const TOASTS: &str = "overlay";
const CHALLENGES: &str = "challenges";

/// What the page with the challenges has to know when it opens, which is later than when it
/// was said.
#[derive(Default)]
struct Latest(Mutex<Known>);

#[derive(Default)]
struct Known {
    settings: Value,
    challenges: Value,
    /// Where a toast is showing, so that the challenges make room for it.
    toast: Value,
}

impl Latest {
    fn lock(&self) -> MutexGuard<'_, Known> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn worth_a_window(&self) -> bool {
        let known = self.lock();
        known.settings["overlay"]["challenges"]["enabled"] == true
            && known.challenges.as_array().is_some_and(|c| !c.is_empty())
    }
}

/// Remembers a piece of news and tells the pages. Under the lock, so that a page that opens
/// in the middle cannot end with the older one.
fn tell(app: &AppHandle, name: &str, news: Value, slot: impl Fn(&mut Known) -> &mut Value) {
    let latest = app.state::<Latest>();
    let mut known = latest.lock();
    let _ = app.emit(name, &news);
    *slot(&mut known) = news;
    drop(known);
    if app.get_webview_window(CHALLENGES).is_none()
        && latest.worth_a_window()
        && let Some(toasts) = app.get_webview_window(TOASTS)
    {
        let app = app.clone();
        let _ = toasts.with_webview(move |first| {
            if app.get_webview_window(CHALLENGES).is_none()
                && let Err(e) = open(&app, CHALLENGES, Some(&first))
            {
                eprintln!("unlockd-overlay: cannot show the challenges: {e}");
            }
        });
    }
}

fn tell_settings(app: &AppHandle, settings: Value) {
    tell(app, "settings", settings, |k| &mut k.settings);
}

/// The page is listening. Only now subscribe: the daemon keeps the toasts of an overlay that
/// has not subscribed yet, so none is lost while the page loads.
#[tauri::command]
fn overlay_ready(app: AppHandle, link: State<Link>) {
    let client = link.client.clone();
    link.run(move |notice| match notice {
        Notice::Up => {
            // Not from this thread, which has to read the answer.
            let (client, app) = (client.clone(), app.clone());
            std::thread::spawn(move || {
                if let Ok(settings) = client.call("settings.get", &Value::Null) {
                    tell_settings(&app, settings);
                }
            });
        }
        Notice::Event(mut message) => {
            let data = message["data"].take();
            match message["event"].as_str() {
                Some("overlay.toast") => drop(app.emit("toast", data)),
                Some("overlay.challenges") => {
                    tell(&app, "challenges", data, |k| &mut k.challenges);
                }
                Some("settings.changed") => tell_settings(&app, data),
                _ => {}
            }
        }
        // A daemon that comes back starts its own overlay.
        Notice::Down { connected } => exit(i32::from(!connected)),
    });
}

/// The page with the challenges is listening.
#[tauri::command]
fn challenges_ready(app: AppHandle) {
    let latest = app.state::<Latest>();
    let known = latest.lock();
    let _ = app.emit("settings", &known.settings);
    let _ = app.emit("toast-area", &known.toast);
    let _ = app.emit("challenges", &known.challenges);
}

/// A sound starts and lasts this long. The daemon turns the game down if you want it to.
#[tauri::command]
fn overlay_sounding(link: State<Link>, ms: u32) {
    let client = link.client.clone();
    std::thread::spawn(move || client.call("overlay.sounding", &json!({"ms": ms})));
}

/// Shows the window, or moves and grows the one on screen.
#[tauri::command]
fn overlay_show(window: WebviewWindow, width: i32, height: i32, position: String) {
    if window.label() == TOASTS {
        let area = json!({"width": width, "height": height, "position": position});
        tell(window.app_handle(), "toast-area", area, |k| &mut k.toast);
    }
    on_gtk(&window, move |gtk, layer| {
        let (width, height) = (width.clamp(1, LARGEST), height.clamp(1, LARGEST));
        layer.anchor(gtk, &position);
        gtk.set_size_request(width, height);
        gtk.resize(width, height);
        gtk.show_all();
    });
}

/// Unmaps the window: no surface is left for the compositor to draw or to click on.
#[tauri::command]
fn overlay_hide(window: WebviewWindow) {
    if window.label() == TOASTS {
        tell(window.app_handle(), "toast-area", Value::Null, |k| {
            &mut k.toast
        });
    }
    on_gtk(&window, |gtk, _| gtk.hide());
}

fn on_gtk(
    window: &WebviewWindow,
    act: impl FnOnce(&gtk::ApplicationWindow, &LayerShell) + Send + 'static,
) {
    let inner = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(gtk) = inner.gtk_window() {
            SHELL.with(|shell| {
                if let Some(shell) = shell.get() {
                    act(&gtk, shell);
                }
            });
        }
    });
}

thread_local! {
    /// Lives on the main thread, like all of GTK.
    static SHELL: std::cell::OnceCell<LayerShell> = const { std::cell::OnceCell::new() };
}

/// Creates one of the two layers, hidden. On the main thread. Every incognito window has a web
/// context of its own, and our pages are only served in that of the first. So the second one
/// shares it, and with it the process.
fn open(app: &AppHandle, label: &str, first: Option<&PlatformWebview>) -> tauri::Result<()> {
    let page = WebviewUrl::App(format!("{label}.html").into());
    let mut builder = WebviewWindowBuilder::new(app, label, page)
        .title("Unlockd overlay")
        .transparent(true)
        .decorations(false)
        .focusable(false)
        .visible(false)
        // Nothing it loads is worth keeping on disk.
        .incognito(true)
        .on_navigation(|url| url.scheme() == "tauri" || cfg!(dev));
    if let Some(first) = first {
        builder = builder.with_related_view(first.inner());
    }
    let window = builder.build()?;
    let gtk = window.gtk_window()?;
    let adopted = SHELL.with(|s| s.get().and_then(|s| s.adopt(&gtk)));
    if adopted.is_none() {
        exit(NO_LAYER_SHELL.into());
    }
    gtk.set_accept_focus(false);
    // Clicks go through to the game.
    gtk.input_shape_combine_region(Some(&gtk::cairo::Region::create()));
    Ok(())
}

pub fn run() -> ExitCode {
    // Only Wayland has layers. A desktop that prefers X11 for GTK would hide them from us.
    gtk::gdk::set_allowed_backends("wayland");
    let shell = gtk::init().ok().and_then(|()| LayerShell::new());
    let Some(shell) = shell else {
        eprintln!("unlockd-overlay: this desktop has no layer shell");
        return ExitCode::from(NO_LAYER_SHELL);
    };
    SHELL.with(|cell| cell.set(shell).ok());

    let socket = match socket_path() {
        Ok(path) => path,
        Err(e) => {
            eprintln!("unlockd-overlay: {e}");
            return ExitCode::FAILURE;
        }
    };
    let built = tauri::Builder::default()
        .manage(Link::new(socket))
        .manage(Latest::default())
        .invoke_handler(tauri::generate_handler![
            overlay_ready,
            challenges_ready,
            overlay_sounding,
            overlay_show,
            overlay_hide
        ])
        .setup(|app| Ok(open(app.handle(), TOASTS, None)?))
        .run(crate::context());
    match built {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("unlockd-overlay: {e}");
            ExitCode::FAILURE
        }
    }
}
