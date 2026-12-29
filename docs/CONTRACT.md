# Unlockd memory contract, version 1

A port publishes a copy of its emulated RAM once per emulated frame. Unlockd reads it
and evaluates the RetroAchievements set with rcheevos. The port never talks to the
network, never waits for Unlockd, and pays almost nothing when Unlockd is not attached.

`port-sdk/unlockd_port.h` (MIT, single header, C99 and C++) implements the writer.

## Rendezvous

- Directory: `$UNLOCKD_RUNTIME_DIR/ports`, else `$XDG_RUNTIME_DIR/unlockd/ports`, mode `0700`.
  The port creates it if missing. With neither variable set, the SDK is a silent no-op.
- The port creates `<pid>-<8 hex>.tmp` (mode `0600`), takes `flock(LOCK_EX)`, sizes and
  fills it, then renames it to `<pid>-<8 hex>.umc`. The rename means "ready".
- Liveness is the lock, not the pid (pids differ across sandboxes). If the daemon can take
  `LOCK_SH | LOCK_NB`, the port is gone and the file is deleted. A port that closes cleanly deletes its own file.

## Header (512 bytes, little-endian)

| Offset | Size | Field |
|---:|---:|---|
| 0 | 8 | `magic` = `"UNLOCKD\0"` |
| 8 | 4 | `abi_version` = 1 |
| 12 | 4 | `header_size` = 512 |
| 16 | 4 | `total_size` |
| 20 | 4 | `pid` (informative) |
| 24 | 4 | `console_id` (RetroAchievements console id, 1..255) |
| 28 | 4 | `region_count` (1..8) |
| 32 | 4 | `slot_count` (2..16, default 8) |
| 36 | 4 | `slot_stride` (multiple of 64, at most 128 MiB) |
| 40 | 4 | `slots_offset` = 512 |
| 44 | 4 | `flags`, reserved, 0 |
| 48 | 40 | `rom_hash`: RetroAchievements hash, 32 lowercase hex + NUL, or empty |
| 88 | 64 | `port_id`: stable slug, `[a-z0-9._-]` |
| 152 | 64 | `port_name` (UTF-8, NUL-terminated) |
| 216 | 32 | `port_version` |
| 248 | 8 | reserved |
| 256 | 128 | `regions[8]`: `{u32 ra_address, u32 size, u32 slot_offset, u32 reserved}`; `slot_offset` counts from the start of the slot, so it is at least 64 |
| 384 | 4 | `frame` (atomic, futex word): last published frame |
| 388 | 4 | `reader` (atomic): non-zero while the daemon is attached |
| 392 | 4 | `reset_count` (atomic): bumped on console reset or save-state load |
| 396 | 4 | `closed` (atomic): 1 after a clean shutdown |
| 400 | 112 | reserved |

`ra_address` is an address in RetroAchievements' own flat map for that console, e.g. SNES
work RAM at `0x000000` and cartridge RAM at `0x020000`. Bytes are in the order that map
expects. For the N64 that is how emulators keep RDRAM: 32-bit words in the computer's own
little-endian order, so the console's byte `a` is at `a ^ 3`. N64ModernRuntime keeps it like that too.

## Slots

Each slot: `u32 seq_begin`, `u32 seq_end`, 56 reserved bytes, then the region data.

Writer, for frame `n = frame + 1`, slot `n % slot_count`:
1. If `reader == 0`: store `frame = n`, done. No copy.
2. `seq_begin = n`, copy the regions, `seq_end = n`, `frame = n`, `FUTEX_WAKE` on `frame`.

Reader, for each `n` after the last one seen: require `seq_end == n`, copy out, then require
`seq_begin == n`. If not, the frame was overwritten and counts as dropped. The counter wraps
through 0, so 0 only means "nothing published" before the first frame. Waiting uses `FUTEX_WAIT` (not private) with a short timeout.

## Rules

- Publish once per **emulated** frame, at a point where RAM is coherent. Do not publish
  speculative run-ahead, rewind or rollback frames.
- Call the reset function when a save state is loaded or the console resets.
- A sandboxed port must be given `ports/` only, never its parent: `daemon.sock` lives there and
  can launch programs outside the sandbox.
- After a reset, or when frames are lost, progress towards unfinished achievements starts over.
  Unlockd prefers a missed unlock to a false one.
- The daemon treats the whole file as hostile input and bounds-checks every field.
- Decomps have no console RAM. They must build the regions by translating their own
  structures into the original layout. Only the port can do this.
