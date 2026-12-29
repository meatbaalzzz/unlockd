//! The overlay: a transparent layer over the game that shows toasts and is not there in
//! between. The daemon starts it, and it ends when the daemon does.

use std::process::{ExitCode, exit};

use serde_json::Value;
use tauri::{AppHandle, Emitter, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use gtk::prelude::*;

use crate::ipc::{Link, Notice, socket_path};
use crate::layer::LayerShell;

/// Tells the daemon to use desktop notifications instead.
const NO_LAYER_SHELL: u8 = 3;
/// More than any toast needs at the largest scale. The page is trusted, but not that much.
const LARGEST: i32 = 1600;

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
                    let _ = app.emit("settings", settings);
                }
            });
        }
        Notice::Event(mut message) => {
            let name = match message["event"].as_str() {
                Some("overlay.toast") => "toast",
                Some("settings.changed") => "settings",
                _ => return,
            };
            let _ = app.emit(name, message["data"].take());
        }
        // A daemon that comes back starts its own overlay.
        Notice::Down { connected } => exit(i32::from(!connected)),
    });
}

/// Shows the window, or moves and grows the one on screen.
#[tauri::command]
fn overlay_show(window: WebviewWindow, width: i32, height: i32, position: String) {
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
        .invoke_handler(tauri::generate_handler![
            overlay_ready,
            overlay_show,
            overlay_hide
        ])
        .setup(|app| {
            let window =
                WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
                    .title("Unlockd overlay")
                    .transparent(true)
                    .decorations(false)
                    .focusable(false)
                    .visible(false)
                    // Nothing it loads is worth keeping on disk.
                    .incognito(true)
                    .on_navigation(|url| url.scheme() == "tauri" || cfg!(dev))
                    .build()?;
            let gtk = window.gtk_window()?;
            let adopted = SHELL.with(|s| s.get().and_then(|s| s.adopt(&gtk)));
            if adopted.is_none() {
                exit(NO_LAYER_SHELL.into());
            }
            gtk.set_accept_focus(false);
            // Clicks go through to the game.
            gtk.input_shape_combine_region(Some(&gtk::cairo::Region::create()));
            Ok(())
        })
        .run(crate::context());
    match built {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("unlockd-overlay: {e}");
            ExitCode::FAILURE
        }
    }
}
