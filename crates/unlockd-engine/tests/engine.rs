mod common;

use std::os::unix::fs::FileExt;
use std::time::{Duration, Instant};

use common::{
    COINS, FakePort, LEVEL, Rig, credentials, eventually, game_with, header, start, unlocks_within,
    wait,
};
use unlockd_engine::mock::{self, MockGame, demo_game};
use unlockd_engine::{Credentials, EngineError, EngineEvent};
use unlockd_types::{Challenge, ServerState, SessionState};

#[test]
fn demo_port_earns_the_whole_set_in_casual() {
    let rig = Rig::new();
    let mut demo = rig.demo(&["--wait", "20", "--fps", "240", "--frames", "760"]);

    let mut unlocked = Vec::new();
    let mut updates = Vec::new();
    let mut completed = false;
    let ended = rig.wait("end of session", |e| {
        match e {
            EngineEvent::SessionStarted(s) => {
                assert_eq!(s.state, SessionState::Identifying);
                assert_eq!(s.port.port_id, "demo-port");
                assert_eq!(s.port.port_name, "Demo Port");
                assert_eq!(s.port.console_id, 3);
            }
            EngineEvent::SessionUpdated(s) => updates.push((Instant::now(), s.clone())),
            EngineEvent::Unlocked { achievement, .. } => {
                assert!(achievement.unlocked && achievement.unlocked_at.is_some());
                assert!(achievement.badge_url.starts_with(&rig.server.url()));
                unlocked.push(achievement.id);
            }
            EngineEvent::GameCompleted { ra, .. } => {
                assert_eq!(ra.title, "Demo Quest");
                completed = true;
            }
            EngineEvent::SessionEnded(s) => return Some(s.clone()),
            EngineEvent::Server(_) => {}
        }
        None
    });
    assert!(demo.0.wait().unwrap().success());

    assert_eq!(unlocked, [101, 102, 103, 104, 105]);
    assert!(completed);
    assert_eq!((ended.unlocked, ended.total), (5, 5));
    assert_eq!((ended.frames, ended.dropped_frames), (760, 0));
    assert!(
        updates.windows(2).all(|w| {
            let ((before, a), (after, b)) = (&w[0], &w[1]);
            let same = (a.state, &a.ra, a.unlocked, a.total, &a.challenges)
                == (b.state, &b.ra, b.unlocked, b.total, &b.challenges);
            !same || *after - *before > Duration::from_millis(950)
        }),
        "frame counters are reported once per second at most"
    );
    assert!(rig.engine.sessions().is_empty());
    assert_eq!(std::fs::read_dir(rig.dir.ports()).unwrap().count(), 0);

    assert_eq!(rig.server.unlocked(), [101, 102, 103, 104, 105]);
    assert_eq!(rig.server.calls("startsession").len(), 1);
    assert_eq!(rig.server.calls("submitlbentry").len(), 0);
    for r in rig.server.calls("awardachievement") {
        assert_eq!(r.params["h"], "0", "unlocks are casual");
        assert_eq!(r.params["m"], mock::DEMO_HASH);
    }
    for r in rig.server.requests() {
        assert_ne!(r.params.get("h").map(String::as_str), Some("1"));
        assert!(r.user_agent.starts_with("Unlockd/test rcheevos/12.5"));
    }
}

#[test]
fn state_and_unlock_changes_are_reported_at_once() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    // The unlock comes right after attaching, well within a second of the previous update.
    port.wait_attached();
    port.play(2);
    port.ram[LEVEL] = 1;
    port.play(1);
    let mut states = Vec::new();
    rig.wait("unlock", |e| match e {
        EngineEvent::SessionUpdated(s) => {
            states.push(s.state);
            None
        }
        EngineEvent::Unlocked { .. } => Some(()),
        _ => None,
    });
    assert_eq!(states, [SessionState::Loading, SessionState::Active]);

    let unlocked = Instant::now();
    rig.wait("new unlock count", |e| match e {
        EngineEvent::SessionUpdated(s) if s.unlocked == 1 => Some(()),
        _ => None,
    });
    assert!(unlocked.elapsed() < Duration::from_millis(500));
}

/// Waits until the challenges on screen are the ones with these ids.
#[track_caller]
fn wait_challenges(rig: &Rig, ids: &[u32]) -> Vec<Challenge> {
    rig.wait(&format!("challenges {ids:?}"), |e| match e {
        EngineEvent::SessionUpdated(s) if s.challenges.iter().map(|c| c.id).eq(ids.to_vec()) => {
            Some(s.challenges.clone())
        }
        _ => None,
    })
}

#[test]
fn a_challenge_shows_while_it_can_be_earned() {
    // Level 1 without losing the coins, and it is earned in level 2.
    let trigger = "0xH0011>=1_R:0xH0012<d0xH0012_T:0xH0011=2";
    let rig = Rig::new();
    rig.server.set_games(vec![game_with(trigger)]);
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.ram[COINS] = 5;
    port.play(5);

    port.ram[LEVEL] = 1;
    port.play(2);
    let shown = wait_challenges(&rig, &[101]);
    assert_eq!(shown[0].title, "Out the Door");
    assert_eq!(shown[0].description, "Reach the first level");
    assert!(shown[0].badge_url.starts_with(&rig.server.url()));
    assert_eq!(rig.engine.sessions()[0].challenges, shown);

    // Failed, and out of the level.
    port.ram[COINS] = 4;
    port.ram[LEVEL] = 0;
    port.play(2);
    wait_challenges(&rig, &[]);

    // A reset of the console ends it too.
    port.ram[LEVEL] = 1;
    port.play(2);
    wait_challenges(&rig, &[101]);
    port.reset();
    port.ram[LEVEL] = 0;
    port.play(3);
    wait_challenges(&rig, &[]);

    port.ram[LEVEL] = 1;
    port.play(2);
    wait_challenges(&rig, &[101]);
    port.ram[LEVEL] = 2;
    port.play(2);
    assert_eq!(rig.wait_unlock(), 101);
    wait_challenges(&rig, &[]);

    // An achievement you have is no longer a challenge.
    port.ram[LEVEL] = 0;
    port.play(2);
    port.ram[LEVEL] = 1;
    port.play(5);
    std::thread::sleep(Duration::from_millis(150));
    assert!(rig.engine.sessions()[0].challenges.is_empty());
}

#[test]
fn a_challenge_ends_with_its_session() {
    let rig = Rig::new();
    rig.server
        .set_games(vec![game_with("0xH0011=1_T:0xH0012=9")]);
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(2);
    port.ram[LEVEL] = 1;
    port.play(2);
    wait_challenges(&rig, &[101]);
    rig.engine.set_credentials(None);
    wait_challenges(&rig, &[]);
    rig.engine.set_credentials(Some(credentials()));
    port.wait_attached();
    port.play(2);
    wait_challenges(&rig, &[101]);
    port.set_word(396, 1);
    port.announce();
    assert!(rig.wait_end().challenges.is_empty());
}

#[test]
fn killed_port_ends_its_session() {
    let rig = Rig::new();
    let mut demo = rig.demo(&["--wait", "20", "--frames", "6000"]);
    rig.wait_state(SessionState::Active);
    demo.0.kill().unwrap();
    let killed = Instant::now();
    rig.wait_end();
    assert!(killed.elapsed() < Duration::from_secs(1));
    assert_eq!(std::fs::read_dir(rig.dir.ports()).unwrap().count(), 0);
}

#[test]
fn reset_clears_progress_and_cannot_unlock_by_itself() {
    let rig = Rig::new();
    rig.server.set_games(vec![game_with("0xH0011=1.40.")]);
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(2);
    port.ram[LEVEL] = 1;
    port.play(30);
    port.reset();
    port.play(30);
    assert!(unlocks_within(&rig, Duration::from_millis(100)).is_empty());
    port.play(15);
    assert_eq!(rig.wait_unlock(), 101);
}

#[test]
fn memory_restored_by_a_save_state_is_not_an_achievement() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(5);
    // The engine sees the last old frame, the reset and the first new frame all at once.
    port.fill();
    port.reset();
    port.ram[LEVEL] = 1;
    port.ram[COINS] = 10;
    port.fill();
    port.announce();
    port.play(20);
    assert!(unlocks_within(&rig, Duration::from_millis(100)).is_empty());
}

#[test]
fn frames_that_were_overwritten_are_counted() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(5);
    std::thread::sleep(Duration::from_millis(300));
    for _ in 0..20 {
        port.fill();
    }
    port.announce();
    std::thread::sleep(Duration::from_millis(50));
    port.set_word(396, 1);
    let ended = rig.wait_end();
    assert_eq!((ended.frames, ended.dropped_frames), (5 + 8, 12));
}

#[test]
fn frame_counter_wraps() {
    let rig = Rig::new();
    let mut port = FakePort::from_header(&rig.dir.ports(), &header(), u32::MAX - 10);
    port.wait_attached();
    port.play(30);
    assert!(port.frame < 100);
    port.ram[LEVEL] = 1;
    port.play(1);
    assert_eq!(rig.wait_unlock(), 101);
    port.set_word(396, 1);
    let ended = rig.wait_end();
    assert_eq!((ended.frames, ended.dropped_frames), (31, 0));
}

#[test]
fn counter_going_backwards_is_survived() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(20);
    port.frame = 3;
    port.play(10);
    port.ram[LEVEL] = 1;
    port.play(1);
    assert_eq!(rig.wait_unlock(), 101);
}

#[test]
fn malformed_files_never_become_sessions() {
    let rig = Rig::new();
    let ports = rig.dir.ports();
    let mut kept = Vec::new();
    let mut plant = |header: &[u8]| kept.push(FakePort::from_header(&ports, header, 0));
    plant(&[]);
    plant(&header()[..100]);
    plant(&[0xFF; 512]);
    for at in (0..384).step_by(4) {
        // Informative or reserved, and the padding after short strings.
        let free = matches!(at, 20 | 44 | 80..=87 | 100..=151 | 164..=215 | 220..=255);
        let unused_region = at >= 268;
        if free || unused_region {
            continue;
        }
        let mut h = header();
        h[at..at + 4].fill(0xFF);
        plant(&h);
    }
    std::os::unix::fs::symlink("/etc/passwd", ports.join("1-0000aaaa.umc")).unwrap();
    std::fs::create_dir(ports.join("1-0000bbbb.umc")).unwrap();
    let fifo = std::ffi::CString::new(ports.join("1-0000cccc.umc").to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0);

    // A second engine finds the same files through its startup scan.
    let (engine, events) = start(&ports, &rig.server, Some(credentials()), |_| None);
    for events in [&rig.events, &events] {
        let good = FakePort::new(&ports);
        let id = good.path.file_stem().unwrap().to_str().unwrap().to_owned();
        wait(events, "the only good port", |e| match e {
            EngineEvent::SessionStarted(s) if s.port.session_id == id => Some(()),
            // The name and version fields accept any terminated text.
            EngineEvent::SessionStarted(s) => {
                let planted = kept
                    .iter()
                    .any(|p| p.path.file_stem().unwrap().to_str() == Some(&s.port.session_id));
                let odd = s.port.port_name != "Fake Port" || s.port.port_version != "0.1";
                assert!(!planted || odd, "{s:?}");
                None
            }
            _ => None,
        });
    }
    drop(engine);
}

#[test]
fn file_truncated_under_the_engine_ends_only_that_session() {
    let rig = Rig::new();
    for size in [0, 100, 390, 600] {
        let mut port = FakePort::new(&rig.dir.ports());
        port.wait_attached();
        port.play(3);
        port.file.set_len(size).unwrap();
        if size > 400 {
            // The header survived, so the engine goes on to read a slot that is gone.
            port.file.write_all_at(&9u32.to_le_bytes(), 384).unwrap();
            port.file.set_len(size).unwrap();
        }
        let ended = rig.wait_end();
        assert!(ended.message.is_some(), "size {size}");
    }
}

#[test]
fn paused_port_stays_connected() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(10);
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(rig.engine.sessions()[0].state, SessionState::Active);
    let frames = rig.engine.sessions()[0].frames;
    assert_eq!(frames, 10);
    rig.events.try_iter().for_each(drop);
    std::thread::sleep(Duration::from_millis(1200));
    assert_eq!(rig.events.try_iter().count(), 0, "nothing changed");
    port.ram[LEVEL] = 1;
    port.play(1);
    assert_eq!(rig.wait_unlock(), 101);
}

#[test]
fn login_and_logout_during_a_session() {
    let rig = Rig::with(None, |_| None);
    let mut port = FakePort::new(&rig.dir.ports());
    rig.wait_state(SessionState::NotLoggedIn);
    assert!(!port.attached());
    assert_eq!(rig.server.requests().len(), 0);

    let (account, c) = rig.engine.login(mock::USERNAME, mock::PASSWORD).unwrap();
    assert_eq!(account.username, mock::USERNAME);
    rig.engine.set_credentials(Some(c));
    port.wait_attached();
    port.play(3);
    port.ram[LEVEL] = 1;
    port.play(1);
    assert_eq!(rig.wait_unlock(), 101);

    rig.engine.set_credentials(None);
    eventually("detach", || !port.attached());
    port.ram[COINS] = 10;
    port.play(10);
    assert!(unlocks_within(&rig, Duration::from_millis(100)).is_empty());
    assert_eq!(rig.engine.sessions()[0].state, SessionState::NotLoggedIn);
}

#[test]
fn rejected_token_asks_for_login() {
    let rig = Rig::new();
    rig.server.set_token("another");
    let port = FakePort::new(&rig.dir.ports());
    let s = rig.wait_state(SessionState::NotLoggedIn);
    assert_eq!(s.message.unwrap(), "The login has expired");
    let c = Credentials {
        token: "another".into(),
        ..credentials()
    };
    rig.engine.set_credentials(Some(c));
    port.wait_attached();
}

#[test]
fn games_without_a_set() {
    let rig = Rig::with(Some(credentials()), |p| {
        (p.port_id == "fake-port").then(|| mock::DEMO_HASH.into())
    });
    let mut unknown = header();
    unknown[48..80].fill(b'0');
    let _unknown = FakePort::from_header(&rig.dir.ports(), &unknown, 0);
    let s = rig.wait_state(SessionState::NoSet);
    assert_eq!((s.ra, s.message), (None, None));

    let mut silent = header();
    silent[48..80].fill(0);
    let resolved = FakePort::from_header(&rig.dir.ports(), &silent, 0);
    resolved.wait_attached();

    silent[88..97].copy_from_slice(b"other-one");
    let _nameless = FakePort::from_header(&rig.dir.ports(), &silent, 0);
    let s = rig.wait_state(SessionState::NoSet);
    assert!(s.hash.is_none() && s.message.is_some());

    rig.server.set_games(vec![MockGame {
        achievements: vec![],
        ..demo_game()
    }]);
    let _empty = FakePort::new(&rig.dir.ports());
    let s = rig.wait_state(SessionState::NoSet);
    assert_eq!(s.ra.unwrap().title, "Demo Quest");
}

#[test]
fn server_down_at_start_then_back() {
    let rig = Rig::new();
    rig.server.set_online(false);
    let port = FakePort::new(&rig.dir.ports());
    let s = rig.wait_state(SessionState::Error);
    assert_eq!(s.message.unwrap(), "Could not reach the server");
    rig.server.set_online(true);
    port.wait_attached();
    rig.wait("server online", |e| {
        matches!(e, EngineEvent::Server(ServerState::Online)).then_some(())
    });
}

#[test]
fn unlocks_survive_an_outage_and_the_end_of_the_game() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(3);
    rig.server.set_online(false);
    port.ram[LEVEL] = 1;
    port.play(1);
    assert_eq!(rig.wait_unlock(), 101);
    rig.wait("server offline", |e| {
        matches!(e, EngineEvent::Server(ServerState::Offline)).then_some(())
    });
    port.set_word(396, 1);
    drop(port);
    rig.wait_end();
    std::thread::sleep(Duration::from_millis(1500));
    assert!(rig.server.unlocked().is_empty());
    assert_eq!(rig.engine.pending_unlocks(), 1);
    rig.server.set_online(true);
    eventually("late unlock", || rig.server.unlocked() == [101]);
    eventually("nothing left", || rig.engine.pending_unlocks() == 0);
    let late = rig.server.calls("awardachievement").pop().unwrap();
    assert!(late.params["o"].parse::<u32>().unwrap() >= 1);
}

#[test]
fn completing_the_set_and_quitting_at_once_still_counts() {
    let rig = Rig::new();
    rig.server
        .set_games(vec![game_with("0xH0011=1_d0xH0011=0")]);
    rig.server.set_delay(Duration::from_millis(200));
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(3);
    port.ram[LEVEL] = 1;
    port.play(1);
    port.set_word(396, 1);
    rig.wait_end();
    rig.wait("completion", |e| {
        matches!(e, EngineEvent::GameCompleted { .. }).then_some(())
    });
}

#[test]
fn slow_server_does_not_stall_frames() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(3);
    rig.server.set_delay(Duration::from_secs(1));
    port.ram[LEVEL] = 1;
    port.play(100);
    port.ram[COINS] = 10;
    port.play(50);
    assert!(rig.server.unlocked().is_empty());
    port.set_word(396, 1);
    let ended = rig.wait_end();
    assert_eq!((ended.frames, ended.dropped_frames), (153, 0));
    assert_eq!(ended.unlocked, 2);
    eventually("both unlocks", || rig.server.unlocked() == [101, 102]);
}

#[test]
fn every_session_downloads_the_set_again() {
    let rig = Rig::new();
    let first = FakePort::new(&rig.dir.ports());
    first.wait_attached();
    drop(first);
    rig.wait_end();

    // The logic changes on the server between two sessions.
    rig.server
        .set_games(vec![game_with("0xH0040=7_d0xH0040=0")]);
    let mut second = FakePort::new(&rig.dir.ports());
    second.wait_attached();
    second.play(2);
    second.ram[LEVEL] = 1;
    second.play(5);
    assert!(unlocks_within(&rig, Duration::from_millis(50)).is_empty());
    second.ram[0x40] = 7;
    second.play(1);
    assert_eq!(rig.wait_unlock(), 101);
    assert_eq!(rig.server.calls("achievementsets").len(), 2);
}

#[test]
fn unlocked_achievements_do_not_repeat() {
    let rig = Rig::new();
    rig.server.unlock(101);
    let mut port = FakePort::new(&rig.dir.ports());
    let s = rig.wait_state(SessionState::Active);
    assert_eq!((s.unlocked, s.total), (1, 5));
    // Cartridge RAM is not published by this port, so 103 cannot be evaluated.
    assert!(s.message.unwrap().starts_with("1 achievements"));
    port.wait_attached();
    port.play(3);
    port.ram[LEVEL] = 1;
    port.play(5);
    assert!(unlocks_within(&rig, Duration::from_millis(100)).is_empty());
    assert_eq!(rig.server.calls("awardachievement").len(), 0);
}

#[test]
fn restarted_engine_finds_running_ports_and_cleans_up_dead_ones() {
    let rig = Rig::new();
    let ports = rig.dir.ports();
    let mut port = FakePort::new(&ports);
    port.wait_attached();
    port.play(5);
    let Rig {
        engine,
        events,
        server,
        dir,
    } = rig;
    engine.shutdown();
    assert!(
        events
            .try_iter()
            .any(|e| matches!(e, EngineEvent::SessionEnded(_)))
    );
    assert!(!port.attached());
    assert!(port.path.exists());

    let dead = FakePort::new(&ports);
    let dead_path = dead.path.clone();
    drop(dead);
    let abandoned = ports.join("1-0000dddd.tmp");
    let recent = ports.join("1-0000eeee.tmp");
    std::fs::File::create(&recent).unwrap();
    std::fs::File::create(&abandoned)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - Duration::from_secs(600))
        .unwrap();

    let (_engine, events) = start(&ports, &server, Some(credentials()), |_| None);
    port.wait_attached();
    port.play(2);
    port.ram[LEVEL] = 1;
    port.play(1);
    wait(&events, "unlock", |e| {
        matches!(e, EngineEvent::Unlocked { .. }).then_some(())
    });
    assert!(!dead_path.exists() && !abandoned.exists() && recent.exists());
    drop(dir);
}

#[test]
fn replaced_ports_directory_is_watched_again() {
    let rig = Rig::new();
    let ports = rig.dir.ports();
    std::fs::remove_dir_all(&ports).unwrap();
    eventually("new directory", || ports.is_dir());
    let port = FakePort::new(&ports);
    port.wait_attached();
}

#[test]
fn account_and_browsing_calls() {
    let rig = Rig::with(None, |_| None);
    let e = &rig.engine;
    assert!(matches!(
        e.login(mock::USERNAME, "wrong"),
        Err(EngineError::AuthFailed(m)) if m == "Wrong username or password"
    ));
    assert!(matches!(e.fetch_set(9001), Err(EngineError::AuthFailed(_))));

    let (account, c) = e.login("DEMO", mock::PASSWORD).unwrap();
    assert_eq!(
        account.username,
        mock::USERNAME,
        "the server's spelling wins"
    );
    assert!(account.avatar_url.is_some());
    assert_eq!(c.token, mock::TOKEN);
    assert!(!format!("{c:?}").contains(mock::TOKEN));
    assert_eq!(e.login_with_token(&c).unwrap(), account);

    assert_eq!(e.resolve_hash(mock::DEMO_HASH).unwrap(), Some(9001));
    assert_eq!(e.resolve_hash(&"0".repeat(32)).unwrap(), None);

    rig.server.unlock(104);
    e.set_credentials(Some(c));
    let set = e.fetch_set(9001).unwrap();
    assert_eq!(set.ra.title, "Demo Quest");
    assert_eq!((set.achievements.len(), set.unlocked), (5, 1));
    assert_eq!((set.total_points, set.earned_points), (93, 25));
    assert!(set.achievements[3].unlocked);
    assert_eq!(set.achievements[0].rarity, Some(90.0));
    assert!(matches!(e.fetch_set(1), Err(EngineError::NotFound(_))));
    assert_eq!(rig.server.calls("startsession").len(), 0);
    assert_eq!(rig.server.calls("ping").len(), 0);

    rig.server.set_online(false);
    assert!(matches!(
        e.resolve_hash(mock::DEMO_HASH),
        Err(EngineError::Network(_))
    ));
}

/// rcheevos sends the first ping after 30 seconds.
#[test]
#[ignore = "takes 32 seconds"]
fn pings_are_casual() {
    let rig = Rig::new();
    let mut demo = rig.demo(&["--wait", "20", "--frames", "1920", "--hold", "60"]);
    eventually("attach", || {
        rig.engine
            .sessions()
            .iter()
            .any(|s| s.state == SessionState::Active)
    });
    std::thread::sleep(Duration::from_secs(31));
    let pings = rig.server.calls("ping");
    assert_eq!(pings.len(), 1);
    assert_eq!(pings[0].params["h"], "0");
    demo.0.kill().unwrap();
    let ended = rig.wait_end();
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) };
    let ms = |t: libc::timeval| t.tv_sec * 1000 + t.tv_usec / 1000;
    println!(
        "{} frames, {} dropped, {} ms of CPU for the whole test",
        ended.frames,
        ended.dropped_frames,
        ms(usage.ru_utime) + ms(usage.ru_stime)
    );
}
