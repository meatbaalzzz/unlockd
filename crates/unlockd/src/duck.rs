//! Turns a game down while a sound plays over it, and back up afterwards.
//!
//! It works on the game's own PipeWire streams and on nothing else. What it changes is their
//! soft volume, which mixers do not show and the session manager does not remember, so the
//! volume the player chose stays as it was. The daemon does this instead of the overlay
//! because the game has to get its sound back even if the overlay dies.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, SyncSender, channel, sync_channel};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::log;
use crate::paths::which;
use crate::process::{contain, spawn_vital};

/// About half as loud to the ear.
const FACTOR: f64 = 0.25;
/// Longer than any notification.
const LONGEST: Duration = Duration::from_secs(15);

/// PipeWire's own command line tools, which come with it.
#[derive(Clone)]
struct Tools {
    dump: PathBuf,
    cli: PathBuf,
}

impl Tools {
    fn find() -> Option<Self> {
        Some(Self {
            dump: which("pw-dump")?,
            cli: which("pw-cli")?,
        })
    }
}

/// Whether this system has what it takes.
pub fn available() -> bool {
    Tools::find().is_some()
}

enum Msg {
    Down { pids: Vec<u32>, time: Duration },
    Stop(SyncSender<()>),
}

pub struct Duck(Sender<Msg>);

impl Duck {
    pub fn start() -> std::io::Result<Self> {
        let (tx, rx) = channel();
        spawn_vital("duck", move || run(&rx, Tools::find))?;
        Ok(Self(tx))
    }

    /// Turns down the programs with these ids for `time`, or for longer if they already are.
    pub fn down(&self, pids: Vec<u32>, time: Duration) {
        let time = time.min(LONGEST);
        let _ = self.0.send(Msg::Down { pids, time });
    }

    /// Gives every game its sound back before the daemon ends.
    pub fn stop(&self) {
        let (tx, rx) = sync_channel(1);
        let _ = self.0.send(Msg::Stop(tx));
        let _ = rx.recv_timeout(Duration::from_secs(1));
    }
}

fn run(rx: &Receiver<Msg>, tools: impl Fn() -> Option<Tools>) {
    let mut held: Option<Held> = None;
    loop {
        let msg = match &held {
            None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(h) => rx.recv_timeout(h.until.saturating_duration_since(Instant::now())),
        };
        match msg {
            Ok(Msg::Down { pids, time }) => {
                let until = Instant::now() + time;
                match &mut held {
                    Some(h) => h.until = h.until.max(until),
                    None => {
                        held = contain(|| Held::new(&tools()?, &pids, until)).flatten();
                    }
                }
            }
            Ok(Msg::Stop(done)) => {
                if let Some(h) = held.take() {
                    h.release(&[1.0]);
                }
                let _ = done.send(());
                return;
            }
            Err(RecvTimeoutError::Timeout) => {
                if let Some(h) = held.take() {
                    contain(|| h.release(&[0.15, 0.3, 0.45, 0.6, 0.7, 0.8, 0.9, 1.0]));
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// The games that are turned down right now.
struct Held {
    tools: Tools,
    cli: Child,
    streams: Vec<Stream>,
    until: Instant,
}

impl Held {
    fn new(tools: &Tools, pids: &[u32], until: Instant) -> Option<Self> {
        let streams = streams(&dump(tools)?, pids);
        if streams.is_empty() {
            return None;
        }
        // One process that takes every step, because starting one takes longer than a step.
        let cli = Command::new(&tools.cli)
            .env("LC_ALL", "C")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        let cli = match cli {
            Ok(cli) => cli,
            Err(e) => {
                log!("warning: cannot turn the game down: {e}");
                return None;
            }
        };
        let mut held = Self {
            tools: tools.clone(),
            cli,
            streams,
            until,
        };
        held.ramp(&[0.75, 0.5, 0.25, 0.0], Duration::from_millis(30));
        Some(held)
    }

    /// `steps` go from 0, turned down, to 1, as loud as it was.
    fn ramp(&mut self, steps: &[f64], pause: Duration) {
        for (i, step) in steps.iter().enumerate() {
            if i > 0 {
                std::thread::sleep(pause);
            }
            let mut text = String::new();
            for s in &self.streams {
                let gain = FACTOR + (1.0 - FACTOR) * step;
                let values: Vec<String> =
                    s.soft.iter().map(|v| format!("{:.6}", v * gain)).collect();
                text += &format!(
                    "s {} Props {{ softVolumes: [ {} ] }}\n",
                    s.id,
                    values.join(", ")
                );
            }
            if let Some(input) = &mut self.cli.stdin {
                let _ = input.write_all(text.as_bytes());
            }
        }
    }

    fn release(mut self, steps: &[f64]) {
        // The player may have moved the game's volume meanwhile: then that is what it gets.
        if let Some(now) = dump(&self.tools) {
            for s in &mut self.streams {
                let volume = stream(&now, s.id).and_then(|o| volumes(o, "channelVolumes"));
                if let Some(volume) = volume.filter(|v| *v != s.volume) {
                    s.soft = volume;
                }
            }
        }
        self.ramp(steps, Duration::from_millis(45));
        if let Some(mut input) = self.cli.stdin.take() {
            let _ = input.write_all(b"quit\n");
        }
        let limit = Instant::now() + Duration::from_millis(500);
        while Instant::now() < limit {
            if !matches!(self.cli.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        let _ = self.cli.kill();
        let _ = self.cli.wait();
    }
}

#[derive(Debug, PartialEq)]
struct Stream {
    id: u64,
    /// What the player chose, for each channel.
    volume: Vec<f64>,
    /// What is applied.
    soft: Vec<f64>,
}

fn dump(tools: &Tools) -> Option<Value> {
    // A sound server that hangs must not hang this thread.
    let output = Command::new("timeout")
        .arg("2")
        .arg(&tools.dump)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    serde_json::from_slice(&output.stdout).ok()
}

/// The streams these programs are playing.
fn streams(dump: &Value, pids: &[u32]) -> Vec<Stream> {
    let objects = dump.as_array().map_or(&[][..], Vec::as_slice);
    // PipeWire spells the process id as a number or as text, depending on the program.
    let owned = |props: &Value| {
        let pid = &props["application.process.id"];
        let pid = pid.as_u64().or_else(|| pid.as_str()?.parse().ok());
        pid.is_some_and(|pid| pids.iter().any(|p| u64::from(*p) == pid))
    };
    objects
        .iter()
        .filter(|o| o["info"]["props"]["media.class"] == "Stream/Output/Audio")
        .filter(|o| {
            let props = &o["info"]["props"];
            owned(props)
                || objects.iter().any(|client| {
                    client["id"] == props["client.id"] && owned(&client["info"]["props"])
                })
        })
        .filter_map(|o| {
            let volume = volumes(o, "channelVolumes")?;
            Some(Stream {
                id: o["id"].as_u64()?,
                soft: volumes(o, "softVolumes")
                    .filter(|soft| soft.len() == volume.len())
                    .unwrap_or_else(|| volume.clone()),
                volume,
            })
        })
        .collect()
}

fn stream(dump: &Value, id: u64) -> Option<&Value> {
    dump.as_array()?.iter().find(|o| o["id"] == id)
}

fn volumes(node: &Value, name: &str) -> Option<Vec<f64>> {
    let props = node["info"]["params"]["Props"].as_array()?;
    let list = props.iter().find_map(|p| p[name].as_array())?;
    let list: Option<Vec<f64>> = list.iter().map(Value::as_f64).collect();
    list.filter(|l| !l.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::test_dir;
    use serde_json::json;
    use std::fs;
    use std::path::Path;

    fn node(id: u32, pid: Value, client: u32, volume: f64, soft: Value) -> Value {
        json!({"id": id, "type": "PipeWire:Interface:Node", "info": {
            "props": {"media.class": "Stream/Output/Audio", "client.id": client,
                "application.process.id": pid},
            "params": {"Props": [{"volume": 1.0, "channelVolumes": [volume, volume],
                "softVolumes": soft}, {"params": []}]},
        }})
    }

    #[test]
    fn only_the_streams_of_the_game_are_found() {
        let mut microphone = node(9, json!(70), 1, 1.0, json!([1.0, 1.0]));
        microphone["info"]["props"]["media.class"] = json!("Stream/Input/Audio");
        let dump = json!([
            {"id": 1, "info": {"props": {"application.process.id": 70}}},
            {"id": 2, "info": {"props": {"application.process.id": "71"}}},
            {"id": 3, "info": null},
            microphone,
            node(10, json!(70), 1, 1.0, json!([1.0, 1.0])),
            node(11, json!("70"), 3, 0.5, json!([])),
            node(12, Value::Null, 1, 0.5, json!([0.4, 0.4])),
            node(13, json!(71), 2, 1.0, json!([1.0, 1.0])),
            node(14, Value::Null, 3, 1.0, json!([1.0, 1.0])),
        ]);
        let found = streams(&dump, &[70]);
        assert_eq!(
            found.iter().map(|s| (s.id, s.soft[0])).collect::<Vec<_>>(),
            [(10, 1.0), (11, 0.5), (12, 0.4)]
        );
        assert_eq!(streams(&dump, &[]), []);
        assert_eq!(streams(&json!({"odd": true}), &[70]), []);
    }

    fn script(path: &Path, body: &str) {
        let text = path.with_extension("text");
        fs::write(&text, format!("#!/bin/sh\n{body}\n")).unwrap();
        // Copied by another process, for the reason in overlay.rs.
        let copied = Command::new("install")
            .args(["-m", "755"])
            .args([&text, path])
            .status();
        assert!(copied.unwrap().success());
    }

    /// Tools that say what `dump.json` says and write down what they are told.
    fn fakes(dir: &Path) -> Tools {
        let tools = Tools {
            dump: dir.join("pw-dump"),
            cli: dir.join("pw-cli"),
        };
        let at = dir.display();
        script(&tools.dump, &format!("cat '{at}/dump.json'"));
        script(
            &tools.cli,
            &format!(
                "while read -r l; do [ \"$l\" = quit ] && exit; echo \"$l\" >> '{at}/said'; done"
            ),
        );
        tools
    }

    fn last_line(dir: &Path) -> String {
        let said = fs::read_to_string(dir.join("said")).unwrap_or_default();
        said.lines().last().unwrap_or_default().into()
    }

    #[test]
    fn a_game_is_turned_down_and_back_up() {
        let dir = test_dir("duck");
        let tools = fakes(&dir);
        let write = |volume: f64, soft: f64| {
            let dump = json!([node(10, json!(70), 1, volume, json!([soft, soft]))]);
            fs::write(dir.join("dump.json"), dump.to_string()).unwrap();
        };
        write(0.8, 0.8);
        let (tx, rx) = channel();
        let thread = std::thread::spawn(move || run(&rx, || Some(tools.clone())));
        let down = |ms| {
            let time = Duration::from_millis(ms);
            tx.send(Msg::Down {
                pids: vec![70],
                time,
            })
            .unwrap();
        };
        let wait = |line: &str| {
            let limit = Instant::now() + Duration::from_secs(5);
            while last_line(&dir) != line {
                assert!(Instant::now() < limit, "{line}: {}", last_line(&dir));
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        down(300);
        wait("s 10 Props { softVolumes: [ 0.200000, 0.200000 ] }");
        wait("s 10 Props { softVolumes: [ 0.800000, 0.800000 ] }");

        // The player turns the game down to 0.4 in the middle.
        down(300);
        wait("s 10 Props { softVolumes: [ 0.200000, 0.200000 ] }");
        write(0.4, 0.4);
        wait("s 10 Props { softVolumes: [ 0.400000, 0.400000 ] }");

        // Stopping does not wait for the time to be over.
        down(10_000);
        wait("s 10 Props { softVolumes: [ 0.100000, 0.100000 ] }");
        let (done, stopped) = sync_channel(1);
        tx.send(Msg::Stop(done)).unwrap();
        stopped.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            last_line(&dir),
            "s 10 Props { softVolumes: [ 0.400000, 0.400000 ] }"
        );
        thread.join().unwrap();
    }
}
