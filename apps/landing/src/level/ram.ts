/**
 * The level's memory: 32 bytes, written once per frame the way a port publishes its RAM.
 * Everything that watches for achievements reads this and nothing else.
 */
export const RAM_SIZE = 32;

export const AT = {
  frame: 0x00, // 16 bits, little-endian
  x: 0x10, // 16 bits
  y: 0x12,
  state: 0x13,
  dives: 0x14,
  chest: 0x15,
  fire: 0x16, // frames spent sitting by it, up to 180
  wall: 0x17,
  falls: 0x18,
} as const;

/** What the page shows before the level runs, and without scripts: just after the chest. */
export function sample(): Uint8Array {
  const ram = new Uint8Array(RAM_SIZE);
  ram.set([0x6e, 0x00], AT.frame);
  ram.set([0xd2, 0x00, 0x68, 0x00, 0x00, 0x01], AT.x);
  return ram;
}

type Reader = (ram: Uint8Array) => void;
const readers = new Set<Reader>();

export function onFrame(reader: Reader): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

export function publish(ram: Uint8Array): void {
  for (const read of readers) read(ram);
}
