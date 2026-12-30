//! The Unlockd daemon: account, library and sessions behind a Unix socket.
//! `docs/IPC.md` describes the protocol.

pub mod autostart;
pub mod client;
pub mod consoles;
pub mod daemon;
pub mod duck;
pub mod error;
pub mod library;
pub mod overlay;
pub mod paths;
pub mod process;
pub mod quiver;
pub mod server;
pub mod store;
pub mod text;
pub mod watch;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Logs to stderr, which systemd sends to the journal. Never pass account names, tokens,
/// passwords or achievement logic.
#[macro_export]
macro_rules! log {
    ($($arg:tt)*) => {{
        use std::io::Write;
        // Not eprintln!: it panics when stderr is closed.
        let _ = writeln!(std::io::stderr(), $($arg)*);
    }};
}
