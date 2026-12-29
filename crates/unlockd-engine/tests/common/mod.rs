#![allow(dead_code)] // Each test binary uses its own part.

use std::fs::{File, OpenOptions};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use unlockd_engine::mock::{self, DEMO_HASH, MockAchievement, MockGame, MockServer, demo_game};
use unlockd_engine::{Credentials, Engine, EngineConfig, EngineEvent, SessionInfo};

pub const LIMIT: Duration = Duration::from_secs(20);

pub fn credentials() -> Credentials {
    Credentials {
        username: mock::USERNAME.into(),
        token: mock::TOKEN.into(),
    }
}

/// A directory of its own for each test, removed at the end.
pub struct TempDir(pub PathBuf);

impl TempDir {
    pub fn new() -> TempDir {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("engine-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        TempDir(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub struct Rig {
    // Field order is drop order: the engine goes before its server and directory.
    pub engine: Engine,
    pub events: Receiver<EngineEvent>,
    pub server: MockServer,
    pub dir: TempDir,
}

impl Rig {
    pub fn new() -> Rig {
        Rig::with(Some(credentials()), |_| None)
    }

    pub fn with(
        credentials: Option<Credentials>,
        resolve: fn(&unlockd_engine::PortInfo) -> Option<String>,
    ) -> Rig {
        let dir = TempDir::new();
        let server = MockServer::start(0, vec![demo_game()]).unwrap();
        let (engine, events) = start(&dir.ports(), &server, credentials, resolve);
        Rig {
            engine,
            events,
            server,
            dir,
        }
    }

    /// Waits for an event that `pick` accepts, skipping the rest.
    #[track_caller]
    pub fn wait<T>(&self, what: &str, pick: impl FnMut(&EngineEvent) -> Option<T>) -> T {
        wait(&self.events, what, pick)
    }

    #[track_caller]
    pub fn wait_state(&self, state: unlockd_types::SessionState) -> SessionInfo {
        self.wait(&format!("{state:?}"), |e| match e {
            EngineEvent::SessionUpdated(s) if s.state == state => Some(s.clone()),
            _ => None,
        })
    }

    #[track_caller]
    pub fn wait_end(&self) -> SessionInfo {
        self.wait("end of session", |e| match e {
            EngineEvent::SessionEnded(s) => Some(s.clone()),
            _ => None,
        })
    }

    #[track_caller]
    pub fn wait_unlock(&self) -> u32 {
        self.wait("unlock", |e| match e {
            EngineEvent::Unlocked { achievement, .. } => Some(achievement.id),
            _ => None,
        })
    }

    pub fn demo(&self, args: &[&str]) -> Kid {
        Kid(Command::new(demo_binary())
            .args(args)
            .env("UNLOCKD_RUNTIME_DIR", &self.dir.0)
            .spawn()
            .unwrap())
    }
}

impl TempDir {
    pub fn ports(&self) -> PathBuf {
        self.0.join("ports")
    }
}

pub fn start(
    ports_dir: &Path,
    server: &MockServer,
    credentials: Option<Credentials>,
    resolve: fn(&unlockd_engine::PortInfo) -> Option<String>,
) -> (Engine, Receiver<EngineEvent>) {
    let (tx, events) = channel();
    let engine = Engine::start(
        EngineConfig {
            ports_dir: ports_dir.to_owned(),
            host: Some(server.url()),
            user_agent: "Unlockd/test".into(),
            credentials,
            resolve_rom: Arc::new(resolve),
        },
        tx,
    )
    .unwrap();
    (engine, events)
}

#[track_caller]
pub fn wait<T>(
    events: &Receiver<EngineEvent>,
    what: &str,
    mut pick: impl FnMut(&EngineEvent) -> Option<T>,
) -> T {
    let deadline = Instant::now() + LIMIT;
    let mut seen = Vec::new();
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match events.recv_timeout(left) {
            Ok(event) => match pick(&event) {
                Some(found) => return found,
                None => seen.push(event),
            },
            Err(_) => panic!("no {what}; saw {seen:#?}"),
        }
    }
}

#[track_caller]
pub fn eventually(what: &str, mut check: impl FnMut() -> bool) {
    let deadline = Instant::now() + LIMIT;
    while !check() {
        assert!(Instant::now() < deadline, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

pub struct Kid(pub Child);

impl Drop for Kid {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub fn demo_binary() -> &'static Path {
    static BINARY: OnceLock<PathBuf> = OnceLock::new();
    BINARY.get_or_init(|| {
        let dir =
            Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("demo-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        mock::build_demo_port(&dir).unwrap()
    })
}

/// Addresses the demo game's first two achievements look at.
pub const LEVEL: usize = 0x11;
pub const COINS: usize = 0x12;

/// The demo game with a single achievement, 101.
pub fn game_with(trigger: &str) -> MockGame {
    MockGame {
        achievements: vec![MockAchievement {
            trigger: trigger.into(),
            ..demo_game().achievements[0].clone()
        }],
        ..demo_game()
    }
}

/// Collects unlocks for a while, for tests that expect none.
pub fn unlocks_within(rig: &Rig, time: Duration) -> Vec<u32> {
    std::thread::sleep(time);
    rig.events
        .try_iter()
        .filter_map(|e| match e {
            EngineEvent::Unlocked { achievement, .. } => Some(achievement.id),
            _ => None,
        })
        .collect()
}

const RAM: usize = 0x2000;
const STRIDE: u32 = 64 + RAM as u32;
const SLOTS: u32 = 8;

/// A port written against CONTRACT.md without the SDK, with control over every step.
pub struct FakePort {
    pub file: File,
    pub path: PathBuf,
    pub frame: u32,
    pub ram: Vec<u8>,
    map: *mut u8,
}

pub fn header() -> Vec<u8> {
    let mut h = vec![0; 512];
    let mut put = |at: usize, v: u32| h[at..at + 4].copy_from_slice(&v.to_le_bytes());
    put(8, 1);
    put(12, 512);
    put(16, 512 + STRIDE * SLOTS);
    put(20, std::process::id());
    put(24, 3);
    put(28, 1);
    put(32, SLOTS);
    put(36, STRIDE);
    put(40, 512);
    put(260, RAM as u32);
    put(264, 64);
    h[..8].copy_from_slice(b"UNLOCKD\0");
    h[48..80].copy_from_slice(DEMO_HASH.as_bytes());
    h[88..97].copy_from_slice(b"fake-port");
    h[152..161].copy_from_slice(b"Fake Port");
    h[216..219].copy_from_slice(b"0.1");
    h
}

impl FakePort {
    pub fn new(ports: &Path) -> FakePort {
        FakePort::from_header(ports, &header(), 0)
    }

    pub fn from_header(ports: &Path, header: &[u8], frame: u32) -> FakePort {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let tag = NEXT.fetch_add(1, Ordering::Relaxed);
        let name = format!("{}-{tag:08x}", std::process::id());
        let tmp = ports.join(format!("{name}.tmp"));
        let path = ports.join(format!("{name}.umc"));
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)
            .unwrap();
        file.lock().unwrap();
        let size = 512 + (STRIDE * SLOTS) as usize;
        file.set_len(size as u64).unwrap();
        file.write_all_at(header, 0).unwrap();
        if header.len() >= 388 {
            file.write_all_at(&frame.to_le_bytes(), 384).unwrap();
        }
        let map = unsafe {
            libc::mmap(
                std::ptr::null_mut(),
                4096,
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_SHARED,
                file.as_raw_fd(),
                0,
            )
        };
        assert_ne!(map, libc::MAP_FAILED);
        std::fs::rename(&tmp, &path).unwrap();
        FakePort {
            file,
            path,
            frame,
            ram: vec![0; RAM],
            map: map.cast(),
        }
    }

    pub fn word(&self, at: u64) -> u32 {
        let mut b = [0; 4];
        self.file.read_exact_at(&mut b, at).unwrap();
        u32::from_le_bytes(b)
    }

    pub fn set_word(&self, at: u64, v: u32) {
        self.file.write_all_at(&v.to_le_bytes(), at).unwrap();
    }

    pub fn attached(&self) -> bool {
        self.word(388) != 0
    }

    /// Fills the next slot without announcing it.
    pub fn fill(&mut self) {
        self.frame = self.frame.wrapping_add(1);
        let slot = u64::from(512 + self.frame % SLOTS * STRIDE);
        self.set_word(slot, self.frame);
        self.file.write_all_at(&self.ram, slot + 64).unwrap();
        self.set_word(slot + 4, self.frame);
    }

    pub fn announce(&self) {
        self.set_word(384, self.frame);
        unsafe {
            libc::syscall(
                libc::SYS_futex,
                self.map.add(384),
                libc::FUTEX_WAKE,
                i32::MAX,
            );
        }
    }

    pub fn publish(&mut self) {
        self.fill();
        self.announce();
    }

    /// Publishes `frames` frames slowly enough for the engine to see every one.
    pub fn play(&mut self, frames: u32) {
        for _ in 0..frames {
            self.publish();
            std::thread::sleep(Duration::from_millis(4));
        }
    }

    pub fn wait_attached(&self) {
        eventually("attach", || self.attached());
    }

    pub fn reset(&self) {
        self.set_word(392, self.word(392).wrapping_add(1));
    }
}

impl Drop for FakePort {
    fn drop(&mut self) {
        unsafe { libc::munmap(self.map.cast(), 4096) };
    }
}
