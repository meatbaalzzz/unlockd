use std::process::ExitCode;

use unlockd_daemon::{VERSION, daemon, log};

fn main() -> ExitCode {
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
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            log!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
