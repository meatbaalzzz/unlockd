//! The few functions of gtk-layer-shell the overlay needs. The library is opened while
//! running, so that a desktop without it still gets the app, and desktop notifications
//! instead of the overlay.

use gtk::glib::translate::ToGlibPtr;
use gtk::prelude::*;
use libloading::{Library, Symbol};
use std::ffi::{CStr, c_char, c_int};

type Window = *mut gtk::ffi::GtkWindow;

// From gtk-layer-shell.h.
const LAYER_OVERLAY: c_int = 3;
const EDGES: [(c_int, &str); 4] = [(0, "left"), (1, "right"), (2, "top"), (3, "bottom")];
const KEYBOARD_NONE: c_int = 0;

pub struct LayerShell(Library);

impl LayerShell {
    /// `None` when the library or the compositor cannot do it. GTK must be running.
    pub fn new() -> Option<Self> {
        // SAFETY: a system library whose initialisers only register Wayland interfaces.
        let library = unsafe { Library::new("libgtk-layer-shell.so.0") }.ok()?;
        let shell = Self(library);
        // SAFETY: `gboolean gtk_layer_is_supported(void)`.
        let supported =
            unsafe { shell.get::<unsafe extern "C" fn() -> c_int>(c"gtk_layer_is_supported")?() };
        (supported != 0).then_some(shell)
    }

    /// # Safety
    /// `T` must be the C signature of the function.
    unsafe fn get<T>(&self, name: &CStr) -> Option<Symbol<'_, T>> {
        unsafe { self.0.get(name.to_bytes_with_nul()) }.ok()
    }

    /// Makes `window` a layer above everything, full screen games included. Call it before
    /// the window is shown for the first time.
    pub fn adopt(&self, window: &gtk::ApplicationWindow) -> Option<()> {
        let w: Window = window.upcast_ref::<gtk::Window>().to_glib_none().0;
        // SAFETY: signatures from gtk-layer-shell.h, and `w` is a live window.
        unsafe {
            self.get::<unsafe extern "C" fn(Window)>(c"gtk_layer_init_for_window")?(w);
            self.get::<unsafe extern "C" fn(Window, *const c_char)>(c"gtk_layer_set_namespace")?(
                w,
                c"unlockd-overlay".as_ptr(),
            );
            self.get::<unsafe extern "C" fn(Window, c_int)>(c"gtk_layer_set_layer")?(
                w,
                LAYER_OVERLAY,
            );
            // -1: ignore the space panels reserve, so corners are the corners of the screen.
            self.get::<unsafe extern "C" fn(Window, c_int)>(c"gtk_layer_set_exclusive_zone")?(
                w, -1,
            );
            self.get::<unsafe extern "C" fn(Window, c_int)>(c"gtk_layer_set_keyboard_mode")?(
                w,
                KEYBOARD_NONE,
            );
        }
        Some(())
    }

    /// Puts the window in a corner such as `top-right`, or at an edge such as `top-center`.
    pub fn anchor(&self, window: &gtk::ApplicationWindow, position: &str) {
        let w: Window = window.upcast_ref::<gtk::Window>().to_glib_none().0;
        // SAFETY: `void gtk_layer_set_anchor(GtkWindow*, GtkLayerShellEdge, gboolean)`.
        unsafe {
            let set =
                self.get::<unsafe extern "C" fn(Window, c_int, c_int)>(c"gtk_layer_set_anchor");
            if let Some(set) = set {
                for (edge, name) in EDGES {
                    set(w, edge, position.split('-').any(|p| p == name).into());
                }
            }
        }
    }
}
