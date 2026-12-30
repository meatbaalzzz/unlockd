import type { ToastTheme } from "../types";

interface Note {
  /** Start, in seconds. */
  t: number;
  /** Frequency in Hz. */
  f: number;
  /** Length in seconds. */
  d: number;
  /** 0 to 1, before the master gain. */
  g?: number;
  wave?: "sine" | "triangle" | "pulse12" | "pulse25" | "pulse50" | "noise";
  /** Glide to this frequency. */
  to?: number;
}

const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12);

function run(notes: readonly number[], step: number, base: Omit<Note, "t" | "f">, start = 0): Note[] {
  return notes.map((n, i) => ({ ...base, t: start + i * step, f: midi(n) }));
}

// Short original phrases. Each starts with its timeline and lands with its main beat.
export type Cue = ToastTheme | "completed";

const CUES: Record<Cue, () => Note[]> = {
  unlockd: () => [
    ...run([57, 59, 62, 64, 66, 69, 71, 74], 0.08, { d: 0.05, g: 0.28, wave: "triangle" }, 0.42),
    { t: 1.08, f: midi(78), d: 0.5, g: 0.7, wave: "triangle" },
    { t: 1.08, f: midi(69), d: 0.6, g: 0.45, wave: "sine" },
  ],
  trophy: () => [
    { t: 0.02, f: midi(67), d: 0.9, g: 0.5, wave: "sine" },
    { t: 0.16, f: midi(76), d: 1.1, g: 0.42, wave: "sine" },
    { t: 0.16, f: midi(83), d: 0.7, g: 0.12, wave: "sine" },
  ],
  super16: () => [
    ...run([62, 65, 69, 74, 72, 77], 0.075, { d: 0.09, g: 0.42, wave: "pulse25" }, 0.1),
    ...run([62, 65, 69, 74, 72, 77], 0.075, { d: 0.09, g: 0.12, wave: "pulse25" }, 0.26),
    { t: 0.1, f: midi(50), d: 0.42, g: 0.5, wave: "triangle" },
    { t: 0.55, f: midi(81), d: 0.36, g: 0.36, wave: "pulse25" },
  ],
  dmg: () => [
    { t: 0.0, f: 5200, d: 0.05, g: 0.16, wave: "noise" },
    ...run([76, 71, 80], 0.09, { d: 0.07, g: 0.42, wave: "pulse12" }, 0.42),
    { t: 0.72, f: midi(83), d: 0.24, g: 0.42, wave: "pulse12" },
  ],
  cart64: () => [
    { t: 0.42, f: 1500, d: 0.05, g: 0.5, wave: "noise" },
    { t: 0.42, f: 150, to: 58, d: 0.14, g: 1, wave: "sine" },
    { t: 0.6, f: 2600, d: 0.03, g: 0.42, wave: "noise" },
    { t: 0.76, f: midi(74), d: 0.55, g: 0.4, wave: "sine" },
    { t: 0.76, f: midi(74) * 2.76, d: 0.2, g: 0.13, wave: "sine" },
    { t: 0.88, f: midi(79), d: 0.7, g: 0.4, wave: "sine" },
  ],
  arcade: () => [
    { t: 0.0, f: 90, to: 1300, d: 0.2, g: 0.3, wave: "pulse50" },
    ...run([72, 79, 75, 82, 78, 85], 0.055, { d: 0.05, g: 0.3, wave: "pulse50" }, 0.36),
    { t: 0.7, f: midi(84), d: 0.09, g: 0.3, wave: "pulse50" },
    { t: 0.84, f: midi(84), d: 0.2, g: 0.3, wave: "pulse50" },
  ],
  // The unlock phrase climbing twice as far, the badges falling in, and the whole chord.
  completed: () => [
    ...run([57, 59, 62, 64, 66, 69, 71, 74, 76, 78], 0.055, { d: 0.05, g: 0.26, wave: "triangle" }, 0.12),
    { t: 0.8, f: 220, to: 1175, d: 0.32, g: 0.16, wave: "triangle" },
    { t: 1.12, f: 160, to: 52, d: 0.2, g: 0.9, wave: "sine" },
    { t: 1.12, f: 3200, d: 0.05, g: 0.3, wave: "noise" },
    ...run([62, 69, 74, 78], 0, { d: 1.3, g: 0.34, wave: "triangle" }, 1.12),
    ...run([86, 90, 93, 98], 0.075, { d: 0.32, g: 0.2, wave: "sine" }, 1.22),
  ],
};

/** Evens the cues out by ear: at full volume each is as loud as a game at its loudest, and none clips. */
const LEVEL: Record<Cue, number> = {
  unlockd: 0.85, trophy: 0.74, super16: 1.35, dmg: 2.2, cart64: 0.88, arcade: 1.58, completed: 0.5,
};
let context: AudioContext | null = null;
const pulses = new Map<number, PeriodicWave>();
let noise: AudioBuffer | null = null;

function pulse(ctx: BaseAudioContext, duty: number): PeriodicWave {
  const hit = pulses.get(duty);
  if (hit) return hit;
  const size = 32;
  const real = new Float32Array(size);
  const imag = new Float32Array(size);
  for (let n = 1; n < size; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  const wave = ctx.createPeriodicWave(real, imag);
  pulses.set(duty, wave);
  return wave;
}

function hiss(ctx: BaseAudioContext): AudioBuffer {
  if (noise) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  let seed = 0x5a17;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  return noise;
}

export const DEFAULT_VOLUME = 0.85;

/** Seconds from the start of the timeline until the cue has died away. */
export function cueLength(cue: Cue): number {
  return Math.max(...CUES[cue]().map(({ t, d }) => t + d));
}

/** Puts a cue on any audio graph. `volume` goes from 0 to 1, and half of it sounds like about half. */
export function scheduleCue(ctx: BaseAudioContext, cue: Cue, volume: number, start: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = LEVEL[cue] * Math.min(1, Math.max(0, volume)) ** 2;
  master.connect(ctx.destination);
  for (const note of CUES[cue]()) schedule(ctx, master, start, note);
  return master;
}

/**
 * Plays a cue, a theme's or the one for a completed set. Returns a function that cuts it short. Does nothing, quietly, where
 * audio is missing or the browser has not seen a user gesture yet.
 */
export function playCue(cue: Cue, volume = DEFAULT_VOLUME): () => void {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined" || volume <= 0) return () => {};
  let master: GainNode;
  let ctx: AudioContext;
  try {
    ctx = context ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    master = scheduleCue(ctx, cue, volume, ctx.currentTime + 0.02);
  } catch {
    return () => {};
  }
  return () => {
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0, now, 0.02);
    setTimeout(() => master.disconnect(), 200);
  };
}

function schedule(ctx: BaseAudioContext, out: AudioNode, start: number, note: Note): void {
  const { t, f, d, g = 0.5, wave = "sine", to } = note;
  const at = start + t;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(g, at + 0.004);
  envelope.gain.exponentialRampToValueAtTime(0.0008, at + d);
  envelope.connect(out);

  if (wave === "noise") {
    const source = ctx.createBufferSource();
    source.buffer = hiss(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = f;
    source.connect(filter).connect(envelope);
    source.start(at);
    source.stop(at + d + 0.02);
    return;
  }
  const oscillator = ctx.createOscillator();
  if (wave === "pulse12") oscillator.setPeriodicWave(pulse(ctx, 0.125));
  else if (wave === "pulse25") oscillator.setPeriodicWave(pulse(ctx, 0.25));
  else if (wave === "pulse50") oscillator.setPeriodicWave(pulse(ctx, 0.5));
  else oscillator.type = wave;
  oscillator.frequency.setValueAtTime(f, at);
  if (to) oscillator.frequency.exponentialRampToValueAtTime(to, at + d);
  oscillator.connect(envelope);
  oscillator.start(at);
  oscillator.stop(at + d + 0.02);
}
