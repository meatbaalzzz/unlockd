use std::process::ExitCode;

use unlockd_daemon::process::{harden, has_failed};
use unlockd_daemon::{VERSION, daemon, log};

fn main() -> ExitCode {
    if let Err(e) = harden() {
        log!("error: cannot protect the login from core dumps: {e}");
        return ExitCode::FAILURE;
    }
    match std::env::args().nth(1).as_deref() {
        None => {}
        Some("--version" | "-V") => {
            println!("unlockd {VERSION}");
            return ExitCode::SUCCESS;
        }
        Some("--help" | "-h") => {
            println!(
                "Unlockd background daemon. Runs in the foreground until stopped.\nUse unlockctl to talk to it."
            );
            return ExitCode::SUCCESS;
        }
        Some(_) => {
            log!("unlockd takes no arguments; see unlockd --help");
            return ExitCode::from(2);
        }
    }
    match daemon::run() {
        Ok(()) if has_failed() => ExitCode::FAILURE,
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            log!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
