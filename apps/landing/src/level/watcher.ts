import { AT, RAM_SIZE } from "./ram";

/** One check per buried badge, in the order of BURIED. They only ever see bytes. */
const CHECKS: readonly ((now: Uint8Array, before: Uint8Array) => boolean)[] = [
  (now, before) => before[AT.chest] === 0 && now[AT.chest] === 1,
  (now, before) => (before[AT.fire] ?? 0) < 180 && now[AT.fire] === 180,
  (now, before) => now[AT.dives] !== before[AT.dives],
  (now, before) => now[AT.falls] !== before[AT.falls],
  (now, before) => before[AT.wall] === 2 && now[AT.wall] === 3,
];

/** Returns a function that takes each frame and answers with what it has just unlocked. */
export function watch(): (ram: Uint8Array) => number[] {
  const before = new Uint8Array(RAM_SIZE);
  const earned = new Set<number>();
  return (ram) => {
    const fresh: number[] = [];
    CHECKS.forEach((check, i) => {
      if (!earned.has(i) && check(ram, before)) {
        earned.add(i);
        fresh.push(i);
      }
    });
    before.set(ram);
    return fresh;
  };
}
