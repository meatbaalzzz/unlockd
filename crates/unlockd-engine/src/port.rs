//! Reader side of the memory contract (`docs/CONTRACT.md`).
//!
//! The file belongs to another process that may truncate it or fill it with garbage at any
//! moment, so nothing here dereferences a shared mapping. Data is copied with `pread`, which
//! reports truncation as a short read instead of raising SIGBUS. The only mapping exists to
//! give `FUTEX_WAIT` an address; the kernel answers `EFAULT` if the page is gone.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileExt, MetadataExt, OpenOptionsExt};
use std::path::Path;
use std::sync::atomic::{Ordering, fence};
use std::time::Duration;

const HEADER_SIZE: usize = 512;
const SLOT_HEADER: u32 = 64;
/// Far above any console RetroAchievements supports; stops a bogus header from making the
/// daemon allocate gigabytes.
const MAX_SLOT_STRIDE: u32 = 128 * 1024 * 1024;

const OFF_FRAME: u64 = 384;
const OFF_READER: u64 = 388;
const OFF_RESET: u64 = 392;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Region {
    ra_address: u32,
    size: u32,
    slot_offset: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub console_id: u32,
    pub rom_hash: Option<String>,
    pub port_id: String,
    pub port_name: String,
    pub port_version: String,
    slot_count: u32,
    slot_stride: u32,
    regions: Vec<Region>,
}

fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    let mut word = [0; 4];
    word.copy_from_slice(&bytes[offset..offset + 4]);
    u32::from_le_bytes(word)
}

/// The text before the first NUL, or `None` if the field is not terminated.
fn text_at(bytes: &[u8], offset: usize, size: usize) -> Option<&[u8]> {
    let field = &bytes[offset..offset + size];
    field.iter().position(|b| *b == 0).map(|end| &field[..end])
}

fn display_text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .chars()
        .filter(|c| !c.is_control())
        .collect()
}

impl Header {
    fn parse(bytes: &[u8; HEADER_SIZE], file_size: u64) -> Result<Header, &'static str> {
        if &bytes[..8] != b"UNLOCKD\0" {
            return Err("bad magic");
        }
        if u32_at(bytes, 8) != 1 {
            return Err("unsupported contract version");
        }
        if u32_at(bytes, 12) != HEADER_SIZE as u32 || u32_at(bytes, 40) != HEADER_SIZE as u32 {
            return Err("bad header size");
        }
        let total_size = u32_at(bytes, 16);
        let console_id = u32_at(bytes, 24);
        let region_count = u32_at(bytes, 28);
        let slot_count = u32_at(bytes, 32);
        let slot_stride = u32_at(bytes, 36);
        if u64::from(total_size) > file_size {
            return Err("file is smaller than it claims");
        }
        // rcheevos keeps console ids in a byte.
        if !(1..=255).contains(&console_id) {
            return Err("bad console id");
        }
        if !(1..=8).contains(&region_count) {
            return Err("bad region count");
        }
        if !(2..=16).contains(&slot_count) {
            return Err("bad slot count");
        }
        if slot_stride <= SLOT_HEADER || slot_stride % 64 != 0 || slot_stride > MAX_SLOT_STRIDE {
            return Err("bad slot stride");
        }
        let needed = HEADER_SIZE as u64 + u64::from(slot_stride) * u64::from(slot_count);
        if needed > u64::from(total_size) {
            return Err("slots do not fit in the file");
        }

        let mut regions = Vec::with_capacity(region_count as usize);
        for i in 0..region_count as usize {
            let base = 256 + i * 16;
            let region = Region {
                ra_address: u32_at(bytes, base),
                size: u32_at(bytes, base + 4),
                slot_offset: u32_at(bytes, base + 8),
            };
            let size = u64::from(region.size);
            if size == 0 {
                return Err("empty region");
            }
            if u64::from(region.ra_address) + size > 1 << 32 {
                return Err("region address out of range");
            }
            if region.slot_offset < SLOT_HEADER
                || u64::from(region.slot_offset) + size > u64::from(slot_stride)
            {
                return Err("region outside its slot");
            }
            regions.push(region);
        }
        regions.sort_by_key(|r| r.ra_address);
        if regions
            .windows(2)
            .any(|w| u64::from(w[0].ra_address) + u64::from(w[0].size) > w[1].ra_address.into())
        {
            return Err("overlapping regions");
        }

        let hash = text_at(bytes, 48, 40).ok_or("unterminated ROM hash")?;
        let rom_hash = match hash.len() {
            0 => None,
            32 if hash
                .iter()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b)) =>
            {
                Some(display_text(hash))
            }
            _ => return Err("bad ROM hash"),
        };
        let port_id = text_at(bytes, 88, 64).ok_or("unterminated port id")?;
        if port_id.is_empty()
            || !port_id
                .iter()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._-".contains(b))
        {
            return Err("bad port id");
        }
        let port_id = display_text(port_id);
        let name = display_text(text_at(bytes, 152, 64).ok_or("unterminated port name")?);
        let port_version =
            display_text(text_at(bytes, 216, 32).ok_or("unterminated port version")?);
        Ok(Header {
            console_id,
            rom_hash,
            port_name: if name.trim().is_empty() {
                port_id.clone()
            } else {
                name
            },
            port_id,
            port_version,
            slot_count,
            slot_stride,
            regions,
        })
    }
}

/// One coherent copy of the published regions, addressed as RetroAchievements does.
#[derive(Default)]
pub struct Snapshot {
    regions: Vec<(u32, Vec<u8>)>,
}

impl Snapshot {
    /// Copies what is available from `address` and returns how many bytes that was.
    pub fn read(&self, address: u32, out: &mut [u8]) -> usize {
        let mut done = 0;
        for (base, bytes) in &self.regions {
            let Some(at) = (u64::from(address) + done as u64).checked_sub(u64::from(*base)) else {
                break;
            };
            if at >= bytes.len() as u64 {
                continue;
            }
            let source = &bytes[at as usize..];
            let n = source.len().min(out.len() - done);
            out[done..done + n].copy_from_slice(&source[..n]);
            done += n;
            if done == out.len() {
                break;
            }
        }
        done
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Control {
    pub reset_count: u32,
    pub closed: bool,
}

#[derive(Debug)]
pub enum OpenError {
    /// The port that created the file is gone.
    Stale,
    Malformed(&'static str),
    Io(io::Error),
}

impl From<io::Error> for OpenError {
    fn from(e: io::Error) -> Self {
        Self::Io(e)
    }
}

pub struct PortFile {
    file: File,
    futex_page: *mut libc::c_void,
    pub header: Header,
}

// The mapping is only ever passed to the futex system call.
unsafe impl Send for PortFile {}

const PAGE: usize = 4096;

impl PortFile {
    pub fn open(path: &Path) -> Result<PortFile, OpenError> {
        // O_NONBLOCK keeps a FIFO planted under this name from blocking us.
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
            .open(path)?;
        let meta = file.metadata()?;
        if !meta.file_type().is_file() {
            return Err(OpenError::Malformed("not a regular file"));
        }
        if meta.uid() != unsafe { libc::geteuid() } {
            return Err(OpenError::Malformed("owned by another user"));
        }
        if !lock_held(&file)? {
            return Err(OpenError::Stale);
        }
        let mut bytes = [0; HEADER_SIZE];
        file.read_exact_at(&mut bytes, 0)
            .map_err(|_| OpenError::Malformed("truncated header"))?;
        let header = Header::parse(&bytes, meta.len()).map_err(OpenError::Malformed)?;
        let futex_page = unsafe {
            libc::mmap(
                std::ptr::null_mut(),
                PAGE,
                libc::PROT_READ,
                libc::MAP_SHARED,
                file.as_raw_fd(),
                0,
            )
        };
        if futex_page == libc::MAP_FAILED {
            return Err(io::Error::last_os_error().into());
        }
        Ok(PortFile {
            file,
            futex_page,
            header,
        })
    }

    pub fn slot_count(&self) -> u32 {
        self.header.slot_count
    }

    pub fn new_snapshot(&self) -> Snapshot {
        Snapshot {
            regions: self
                .header
                .regions
                .iter()
                .map(|r| (r.ra_address, vec![0; r.size as usize]))
                .collect(),
        }
    }

    pub fn set_attached(&self, attached: bool) -> io::Result<()> {
        self.file
            .write_all_at(&u32::from(attached).to_le_bytes(), OFF_READER)
    }

    fn word(&self, offset: u64) -> io::Result<u32> {
        let mut word = [0; 4];
        self.file.read_exact_at(&mut word, offset)?;
        // Orders this read before the ones that follow, as an acquire load would.
        fence(Ordering::Acquire);
        Ok(u32::from_le_bytes(word))
    }

    /// Last published frame.
    pub fn frame(&self) -> io::Result<u32> {
        // `pread` does not promise a single load of the word. A torn value mixes two frames,
        // and cannot come out the same twice.
        let mut last = self.word(OFF_FRAME)?;
        for _ in 0..16 {
            let again = self.word(OFF_FRAME)?;
            if again == last {
                break;
            }
            last = again;
        }
        // A counter that never rests belongs to a broken port. Any value will do: slots prove
        // which frame they hold.
        Ok(last)
    }

    pub fn control(&self) -> io::Result<Control> {
        let mut words = [0; 8];
        self.file.read_exact_at(&mut words, OFF_RESET)?;
        fence(Ordering::Acquire);
        Ok(Control {
            reset_count: u32_at(&words, 0),
            closed: u32_at(&words, 4) != 0,
        })
    }

    /// Copies frame `n`. Returns `false` if the port overwrote it or never filled it, in
    /// which case `out` holds garbage.
    pub fn read_frame(&self, n: u32, out: &mut Snapshot) -> io::Result<bool> {
        let slot = HEADER_SIZE as u64
            + u64::from(n % self.header.slot_count) * u64::from(self.header.slot_stride);
        if self.word(slot + 4)? != n {
            return Ok(false);
        }
        for (region, (_, bytes)) in self.header.regions.iter().zip(&mut out.regions) {
            self.file
                .read_exact_at(bytes, slot + u64::from(region.slot_offset))?;
        }
        fence(Ordering::Acquire);
        Ok(self.word(slot)? == n)
    }

    /// Sleeps until the frame counter moves away from `seen`, or the timeout passes.
    pub fn wait(&self, seen: u32, timeout: Duration) {
        let spec = libc::timespec {
            tv_sec: timeout.as_secs() as libc::time_t,
            tv_nsec: timeout.subsec_nanos() as libc::c_long,
        };
        let result = unsafe {
            libc::syscall(
                libc::SYS_futex,
                self.futex_page.cast::<u8>().add(OFF_FRAME as usize),
                libc::FUTEX_WAIT,
                seen,
                &spec,
            )
        };
        if result != 0 {
            match io::Error::last_os_error().raw_os_error() {
                Some(libc::EAGAIN | libc::EINTR | libc::ETIMEDOUT) => {}
                // The page is gone. Do not spin while the caller finds out.
                _ => std::thread::sleep(timeout),
            }
        }
    }

    /// Whether the process that created the file is still there.
    pub fn alive(&self) -> bool {
        lock_held(&self.file).unwrap_or(false)
    }
}

impl Drop for PortFile {
    fn drop(&mut self) {
        unsafe { libc::munmap(self.futex_page, PAGE) };
    }
}

pub fn lock_held(file: &File) -> io::Result<bool> {
    match file.try_lock_shared() {
        Ok(()) => Ok(false),
        Err(TryLockError::WouldBlock) => Ok(true),
        Err(TryLockError::Error(e)) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid() -> [u8; HEADER_SIZE] {
        let mut b = [0; HEADER_SIZE];
        b[..8].copy_from_slice(b"UNLOCKD\0");
        let mut put = |at: usize, v: u32| b[at..at + 4].copy_from_slice(&v.to_le_bytes());
        put(8, 1);
        put(12, 512);
        put(16, 512 + 2 * 128);
        put(24, 3);
        put(28, 1);
        put(32, 2);
        put(36, 128);
        put(40, 512);
        put(256, 0x100);
        put(260, 64);
        put(264, 64);
        b[88..92].copy_from_slice(b"port");
        b[152..156].copy_from_slice(b"Name");
        b
    }

    fn parse(b: &[u8; HEADER_SIZE]) -> Result<Header, &'static str> {
        Header::parse(b, u32_at(b, 16).into())
    }

    #[test]
    fn accepts_a_minimal_header() {
        let h = parse(&valid()).unwrap();
        assert_eq!((h.port_id.as_str(), h.port_name.as_str()), ("port", "Name"));
        assert_eq!(h.rom_hash, None);
    }

    #[test]
    fn rejects_every_malformed_field() {
        let u32s: &[(usize, u32, &str)] = &[
            (0, 0, "bad magic"),
            (8, 2, "unsupported contract version"),
            (12, 511, "bad header size"),
            (40, 0, "bad header size"),
            (16, 600, "slots do not fit in the file"),
            (24, 0, "bad console id"),
            (24, 256, "bad console id"),
            (28, 0, "bad region count"),
            (28, 9, "bad region count"),
            (28, u32::MAX, "bad region count"),
            (28, 2, "empty region"),
            (32, 1, "bad slot count"),
            (32, 17, "bad slot count"),
            (36, 0, "bad slot stride"),
            (36, 64, "bad slot stride"),
            (36, 100, "bad slot stride"),
            (36, 0xFFFF_FFC0, "bad slot stride"),
            (36, 192, "slots do not fit in the file"),
            (256, u32::MAX, "region address out of range"),
            (260, 0, "empty region"),
            (260, 65, "region outside its slot"),
            (260, u32::MAX, "region outside its slot"),
            (264, 63, "region outside its slot"),
            (264, u32::MAX, "region outside its slot"),
        ];
        for &(at, value, reason) in u32s {
            let mut b = valid();
            b[at..at + 4].copy_from_slice(&value.to_le_bytes());
            let got = parse(&b);
            let address_overflow = at == 260 && value == u32::MAX;
            if address_overflow {
                assert!(got.is_err());
            } else {
                assert_eq!(got, Err(reason), "offset {at} = {value}");
            }
        }

        let fills: &[(usize, usize, u8, &str)] = &[
            (48, 40, b'a', "unterminated ROM hash"),
            (48, 31, b'a', "bad ROM hash"),
            (48, 32, b'G', "bad ROM hash"),
            (48, 32, b'A', "bad ROM hash"),
            (88, 64, b'a', "unterminated port id"),
            (88, 4, 0, "bad port id"),
            (88, 4, b'/', "bad port id"),
            (152, 64, b'a', "unterminated port name"),
            (216, 32, b'a', "unterminated port version"),
        ];
        for &(at, len, byte, reason) in fills {
            let mut b = valid();
            b[at..at + len].fill(byte);
            assert_eq!(parse(&b), Err(reason), "offset {at}");
        }

        assert_eq!(
            Header::parse(&valid(), 700),
            Err("file is smaller than it claims")
        );
        let mut b = valid();
        b[28] = 2;
        b[272..284].copy_from_slice(&[0x20, 1, 0, 0, 1, 0, 0, 0, 64, 0, 0, 0]);
        assert_eq!(parse(&b), Err("overlapping regions"));
    }

    #[test]
    fn port_text_is_made_safe_to_show() {
        let mut b = valid();
        b[152..159].copy_from_slice(b"A\x1b[1m\xffB");
        assert_eq!(parse(&b).unwrap().port_name, "A[1m\u{fffd}B");
        b[152..159].fill(0);
        assert_eq!(parse(&b).unwrap().port_name, "port");
    }

    #[test]
    fn snapshot_reads_stop_at_gaps_and_cross_adjacent_regions() {
        let s = Snapshot {
            regions: vec![(0, vec![1, 2]), (2, vec![3, 4]), (8, vec![9])],
        };
        let read = |at, n| {
            let mut out = vec![0; n];
            let got = s.read(at, &mut out);
            (got, out)
        };
        assert_eq!(read(1, 3), (3, vec![2, 3, 4]));
        assert_eq!(read(3, 2), (1, vec![4, 0]));
        assert_eq!(read(4, 1), (0, vec![0]));
        assert_eq!(read(8, 1), (1, vec![9]));
        assert_eq!(read(u32::MAX, 4), (0, vec![0; 4]));
    }
}
