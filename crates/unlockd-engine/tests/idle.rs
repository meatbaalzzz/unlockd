//! Alone in its binary, so that no other test's threads are measured.

mod common;

use std::collections::BTreeMap;
use std::sync::mpsc::channel;
use std::time::Duration;

use common::TempDir;

/// Voluntary plus involuntary context switches of every thread of this process.
fn switches() -> BTreeMap<String, u64> {
    std::fs::read_dir("/proc/self/task")
        .unwrap()
        .flatten()
        .filter_map(|task| {
            let status = std::fs::read_to_string(task.path().join("status")).ok()?;
            let count = status
                .lines()
                .filter(|l| l.contains("ctxt_switches"))
                .filter_map(|l| l.split_whitespace().last()?.parse::<u64>().ok())
                .sum();
            Some((task.file_name().into_string().ok()?, count))
        })
        .collect()
}

#[test]
fn idle_engine_never_wakes_up() {
    let dir = TempDir::new();
    let before = switches();
    let (tx, _events) = channel();
    let engine = unlockd_engine::Engine::start(
        unlockd_engine::EngineConfig {
            ports_dir: dir.ports(),
            host: Some("http://127.0.0.1:9".into()),
            user_agent: "Unlockd/test".into(),
            credentials: Some(common::credentials()),
            resolve_rom: std::sync::Arc::new(|_| None),
        },
        tx,
    )
    .unwrap();
    std::thread::sleep(Duration::from_millis(300));
    let own = |all: BTreeMap<String, u64>| -> BTreeMap<String, u64> {
        all.into_iter()
            .filter(|(id, _)| !before.contains_key(id))
            .collect()
    };
    let start = own(switches());
    std::thread::sleep(Duration::from_secs(4));
    let end = own(switches());
    let woken: u64 = end.values().sum::<u64>() - start.values().sum::<u64>();
    println!(
        "idle engine: {} thread(s), {woken} context switches in 4 s",
        end.len()
    );
    assert_eq!(end.len(), 1);
    assert_eq!(woken, 0);
    engine.shutdown();
}
