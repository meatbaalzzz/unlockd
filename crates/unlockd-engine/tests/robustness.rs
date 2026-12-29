//! Ports, servers and files that misbehave.

mod common;

use std::os::fd::AsRawFd;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::channel;
use std::time::Duration;

use common::{COINS, FakePort, LEVEL, Rig, TempDir, eventually, game_with, header, unlocks_within};
use unlockd_engine::mock::{self, MockGame, demo_game};
use unlockd_engine::{EngineError, EngineEvent, guess_console, hash_rom};
use unlockd_types::SessionState;

const DONE: usize = 0x14;
const SETTLE: Duration = Duration::from_millis(100);

/// rcheevos takes the previous value of everything to be 0 at first, so a player who was
/// already on level 1 would seem to have just reached it.
#[test]
fn only_changes_that_were_seen_count() {
    let trigger = "N:d0xH0011=0_0xH0011=1.1._0xH0014=7";
    for seen in [false, true] {
        let rig = Rig::new();
        rig.server.set_games(vec![game_with(trigger)]);
        let mut port = FakePort::new(&rig.dir.ports());
        port.ram[LEVEL] = u8::from(!seen);
        port.wait_attached();
        port.play(10);
        port.ram[LEVEL] = 1;
        port.play(10);
        port.ram[DONE] = 7;
        port.play(10);
        let expected: &[u32] = if seen { &[101] } else { &[] };
        assert_eq!(unlocks_within(&rig, SETTLE), expected, "seen: {seen}");
    }
}

/// "Get there without being hit", and the hit happens in the frames that were lost.
#[test]
fn progress_does_not_survive_lost_frames() {
    const START: usize = 0x10;
    const HIT: usize = 0x12;
    let rig = Rig::new();
    rig.server
        .set_games(vec![game_with("0xH0010=1.1._R:0xH0012=1_0xH0011=1")]);
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(5);
    port.ram[START] = 1;
    port.play(5);
    port.ram[START] = 0;
    port.play(5);
    port.ram[HIT] = 1;
    port.fill();
    port.ram[HIT] = 0;
    for _ in 0..12 {
        port.fill();
    }
    port.ram[LEVEL] = 1;
    port.publish();
    port.play(10);
    assert!(unlocks_within(&rig, SETTLE).is_empty());
    // Frame counters are published once per second.
    eventually("lost frames", || {
        rig.engine.sessions()[0].dropped_frames > 0
    });
}

#[test]
fn sets_are_only_evaluated_on_their_console() {
    let rig = Rig::new();
    let mut sessions = 0;
    for (port_console, set_console, fits) in [
        (4, 6, true),   // Game Boy, Game Boy Color
        (6, 4, true),   // Game Boy Color, Game Boy
        (7, 81, true),  // NES, Famicom Disk System
        (78, 18, true), // Nintendo DSi, Nintendo DS
        (4, 3, false),  // Game Boy, SNES
        (1, 10, false), // Mega Drive, 32X
        (8, 76, false), // PC Engine, PC Engine CD
    ] {
        rig.server.set_games(vec![MockGame {
            console_id: set_console,
            ..demo_game()
        }]);
        let mut h = header();
        h[24] = port_console;
        let port = FakePort::from_header(&rig.dir.ports(), &h, 0);
        if fits {
            sessions += 1;
            port.wait_attached();
        } else {
            let s = rig.wait_state(SessionState::NoSet);
            let message = s.message.unwrap();
            assert!(message.contains("achievements are for"), "{message}");
            assert!(!port.attached());
        }
        // RetroAchievements must not show the player in a game that is not being evaluated.
        assert_eq!(rig.server.calls("startsession").len(), sessions);
        drop(port);
        rig.wait_end();
    }
}

#[test]
fn ports_over_the_limit_wait_for_their_turn() {
    let rig = Rig::new();
    let mut first: Vec<_> = (0..20).map(|_| FakePort::new(&rig.dir.ports())).collect();
    eventually("16 sessions", || rig.engine.sessions().len() == 16);
    let last = first.split_off(16);
    drop(first);
    eventually("the others", || last.iter().all(FakePort::attached));
    eventually("4 sessions", || rig.engine.sessions().len() == 4);
}

#[test]
fn a_counter_that_never_rests_cannot_hold_up_the_engine() {
    let rig = Rig::new();
    let port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    let map = unsafe {
        libc::mmap(
            std::ptr::null_mut(),
            4096,
            libc::PROT_READ | libc::PROT_WRITE,
            libc::MAP_SHARED,
            port.file.as_raw_fd(),
            0,
        )
    };
    assert_ne!(map, libc::MAP_FAILED);
    let counter = unsafe { &*map.cast::<u8>().add(384).cast::<AtomicU32>() };
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !stop.load(Ordering::Relaxed) {
                counter.fetch_add(1, Ordering::Relaxed);
            }
        });
        std::thread::sleep(Duration::from_millis(300));
        let (tx, rx) = channel();
        let engine = rig.engine;
        std::thread::spawn(move || {
            engine.shutdown();
            let _ = tx.send(());
        });
        let ended = rx.recv_timeout(Duration::from_secs(10));
        stop.store(true, Ordering::Relaxed);
        assert!(ended.is_ok(), "shutdown hangs");
    });
}

/// An engine that crashed leaves the port copying frames for nobody.
#[test]
fn a_leftover_reader_flag_is_cleared() {
    let rig = Rig::with(None, |_| None);
    let mut h = header();
    h.resize(392, 0);
    h[388] = 1;
    let port = FakePort::from_header(&rig.dir.ports(), &h, 0);
    rig.wait_state(SessionState::NotLoggedIn);
    assert!(!port.attached());
}

#[test]
fn a_silent_port_is_reported_until_it_goes_on() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    let usual = rig.wait_state(SessionState::Active).message;
    port.play(5);
    assert!(usual.is_some(), "one achievement has no memory here");
    let silent = rig.wait("silence", |e| match e {
        EngineEvent::SessionUpdated(s) if s.message != usual => Some(s.clone()),
        _ => None,
    });
    assert_eq!(silent.state, SessionState::Active);
    assert!(silent.message.unwrap().contains("paused"));
    port.play(1);
    rig.wait("the usual message", |e| match e {
        EngineEvent::SessionUpdated(s) if s.message == usual => Some(()),
        _ => None,
    });
}

#[test]
fn unlocks_lost_at_shutdown_are_counted() {
    let mut rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(3);
    port.ram[LEVEL] = 1;
    port.play(1);
    eventually("delivery", || rig.server.unlocked() == [101]);
    eventually("nothing left", || rig.engine.pending_unlocks() == 0);
    rig.server.set_online(false);
    port.ram[COINS] = 10;
    port.play(1);
    eventually("an unlock to deliver", || rig.engine.pending_unlocks() == 1);
    assert_eq!(rig.engine.stop(), 1);
    assert_eq!(rig.engine.pending_unlocks(), 1);
}

/// rcheevos keeps a game it knows nothing else about in a state that it frees twice, unless it
/// is told that there is no such game.
#[test]
fn answers_with_missing_parts_are_survived() {
    let answer = |sets: &str| {
        format!(
            r#"{{"Success":true,"GameId":1,"Title":"x","ConsoleId":3,"ImageIconUrl":"u",
                "RichPresenceGameId":1,"RichPresencePatch":"","Sets":[{sets}]}}"#
        )
    };
    let untitled = r#"{"AchievementSetId":1,"GameId":1,"Title":null,"Type":"core",
        "ImageIconUrl":"u","Leaderboards":[],"Achievements":[{"ID":1,"Title":null,
        "Description":"d","Points":1,"MemAddr":"0xH0=1","Author":"a","Flags":3,"Type":null,
        "BadgeName":"1","Created":1,"Modified":1,"Rarity":1,"RarityHardcore":1,
        "BadgeURL":"u","BadgeLockedURL":"u"}]}"#;
    for (sets, state) in [("", SessionState::NoSet), (untitled, SessionState::Error)] {
        let rig = Rig::new();
        rig.server.set_answer("achievementsets", 200, &answer(sets));
        rig.server.set_answer("startsession", 500, "{}");
        let _port = FakePort::new(&rig.dir.ports());
        rig.wait_state(state);
        assert_eq!(rig.server.calls("startsession").len(), 0);
    }
}

#[test]
fn nothing_the_server_says_reaches_messages() {
    const SECRET: &str = "SECRET";
    let page = format!("<html><title>{SECRET}</title>{SECRET}</html>");
    let json = format!(r#"{{"Success":false,"Error":"{SECRET}"}}"#);
    for (status, body) in [
        (200, SECRET),
        (200, &page),
        (403, &page),
        (200, &json),
        (401, &json),
        (500, &json),
    ] {
        let rig = Rig::new();
        rig.server.set_answer("login2", status, body);
        rig.server.set_answer("gameid", status, body);
        let _port = FakePort::new(&rig.dir.ports());
        rig.wait("a message", |e| {
            assert!(!format!("{e:?}").contains(SECRET), "{e:?}");
            match e {
                EngineEvent::SessionUpdated(s) => s.message.clone(),
                _ => None,
            }
        });
        let login = rig.engine.login(mock::USERNAME, mock::PASSWORD);
        let hash = rig.engine.resolve_hash(mock::DEMO_HASH);
        for error in [login.unwrap_err(), hash.unwrap_err()] {
            assert!(!error.to_string().contains(SECRET), "{error}");
        }
    }
}

/// A page from something between us and the server is not a refusal.
#[test]
fn an_unlock_answered_with_a_web_page_is_sent_again() {
    let rig = Rig::new();
    let mut port = FakePort::new(&rig.dir.ports());
    port.wait_attached();
    port.play(3);
    rig.server.set_answer(
        "awardachievement",
        200,
        "<html>Log in to this network</html>",
    );
    port.ram[LEVEL] = 1;
    port.play(1);
    eventually("a retry", || rig.server.calls("awardachievement").len() > 2);
    assert_eq!(rig.engine.pending_unlocks(), 1);
    assert_eq!(rig.wait_unlock(), 101);

    let no = r#"{"Success":false,"Error":"no","Code":"access_denied"}"#;
    rig.server.set_answer("awardachievement", 403, no);
    eventually("the refusal", || rig.engine.pending_unlocks() == 0);
    rig.wait("its message", |e| match e {
        EngineEvent::SessionUpdated(s) => s
            .message
            .as_ref()
            .filter(|m| m.starts_with("An unlock was refused"))
            .cloned(),
        _ => None,
    });
}

/// rcheevos 12.5.0 crashes on each of these.
#[test]
fn dangerous_disc_files_are_refused() {
    let dir = TempDir::new();
    let long_size = format!("3\n1 0 4 {} track01.bin 0\n", "2".repeat(900));
    for (console, name, body) in [
        (12, "loop.m3u", "loop.m3u\n"),
        (76, "game.iso", "abc"),
        (76, "disc.m3u", "game.iso\n"),
        (40, "long.gdi", &long_size),
        (40, "short.gdi", "3\n1"),
        (40, "empty.gdi", ""),
    ] {
        let path = dir.0.join(name);
        std::fs::write(&path, body).unwrap();
        let result = hash_rom(console, &path);
        assert!(
            matches!(result, Err(EngineError::Unsupported(_))),
            "{name}: {result:?}"
        );
        let _ = guess_console(&path);
    }
}

#[test]
fn ordinary_playlists_and_gdi_files_are_read() {
    let dir = TempDir::new();
    let file = |name: &str, body: &[u8]| {
        let path = dir.0.join(name);
        std::fs::write(&path, body).unwrap();
        path
    };
    file("disk.dsk", b"abc");
    let playlist = file("game.m3u", b"# comment\r\ndisk.dsk\r\n");
    assert_eq!(
        hash_rom(29, &playlist).unwrap(),
        "900150983cd24fb0d6963f7d28e17f72"
    );

    // A disc that says it is a Dreamcast one but names no program: only reading the third
    // track gets as far as that.
    let mut track = vec![0; 2352 * 20];
    track[16..272].fill(b' ');
    track[16..32].copy_from_slice(b"SEGA SEGAKATANA ");
    file("track 03.bin", &track);
    let tracks =
        b"3\n1 0 4 2352 a.bin 0\n2 600 0 2352 b.raw 0\n3 45000 4 2352 \"track 03.bin\" 0\n";
    let error = hash_rom(40, &file("game.gdi", tracks)).unwrap_err();
    assert!(error.to_string().contains("IP.BIN"), "{error}");
}
