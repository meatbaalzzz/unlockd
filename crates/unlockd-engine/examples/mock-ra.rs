//! Fake RetroAchievements server: `cargo run -p unlockd-engine --example mock-ra -- 8099`
//!
//! Point the daemon at the printed address and run `port-sdk/demo/demo_port --wait 30`.
//! The player has a collection of twelve made-up games, which the web API reports with the key
//! `demo-key`. `--keep` remembers unlocks between play sessions; by default each one starts clean.

use unlockd_engine::mock::{MockServer, PASSWORD, USERNAME, WEB_KEY, collection};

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
    let server = MockServer::start(port, collection())?;
    server.fill();
    server.set_forgetful(!keep);
    println!("mock RetroAchievements on {}", server.url());
    println!("user: {USERNAME}  password: {PASSWORD}  web API key: {WEB_KEY}");
    server.join();
    Ok(())
}
