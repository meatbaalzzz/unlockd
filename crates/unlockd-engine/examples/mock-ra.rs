//! Fake RetroAchievements server: `cargo run -p unlockd-engine --example mock-ra -- 8099`
//!
//! Point the daemon at the printed address and run `port-sdk/demo/demo_port --wait 30`.
//! It also knows Super Mario 64, to try integrations/n64recomp.
//! `--keep` remembers unlocks between play sessions; by default each one starts clean.

use unlockd_engine::mock::{MockServer, PASSWORD, USERNAME, demo_game, mario_game};

fn main() -> std::io::Result<()> {
    let (mut port, mut keep) = (8099, false);
    for arg in std::env::args().skip(1) {
        match (arg.as_str(), arg.parse()) {
            ("--keep", _) => keep = true,
            (_, Ok(number)) => port = number,
            _ => {
                eprintln!("usage: mock-ra [PORT] [--keep]");
                std::process::exit(2);
            }
        }
    }
    let server = MockServer::start(port, vec![demo_game(), mario_game()])?;
    server.set_forgetful(!keep);
    println!("mock RetroAchievements on {}", server.url());
    println!("user: {USERNAME}  password: {PASSWORD}");
    server.join();
    Ok(())
}
