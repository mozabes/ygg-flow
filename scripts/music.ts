/** Makes the examples' music, so that it is ours: 16 bars at 120 beats a minute, which go around. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RATE = 48000;
const BEAT = 0.5;
const BARS = 16;
const LENGTH = BARS * 4 * BEAT;
const size = LENGTH * RATE;
const left = new Float32Array(size);
const right = new Float32Array(size);
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Adds a sound at a time. What goes past the end comes back at the start, so that the loop has no gap. */
function play(at: number, seconds: number, side: number, make: (t: number) => number) {
  const start = Math.round(at * RATE);
  for (let i = 0; i < seconds * RATE; i++) {
    const v = make(i / RATE);
    const to = (start + i) % size;
    left[to] += v * (1 - Math.max(0, side));
    right[to] += v * (1 + Math.min(0, side));
  }
}
const kick = (at: number, loud = 0.85) => {
  let phase = 0;
  play(at, 0.32, 0, (t) => {
    phase += (2 * Math.PI * (46 + 130 * Math.exp(-t * 34))) / RATE;
    return Math.sin(phase) * Math.exp(-t * 11) * loud;
  });
};
const clap = (at: number) => {
  let low = 0;
  play(at, 0.22, 0.1, (t) => {
    const n = random();
    low += (n - low) * 0.35;
    return (n - low) * (Math.exp(-t * 24) + 0.5 * Math.exp(-Math.abs(t - 0.014) * 200)) * 0.26;
  });
};
const hat = (at: number, loud: number, long: number) => {
  let low = 0;
  play(at, long * 5, random() * 0.4, (t) => {
    const n = random();
    low += (n - low) * 0.75;
    return (n - low) * Math.exp(-t / long) * loud;
  });
};
/** A soft saw, made of its first harmonics, fewer as it fades. */
const saw = (at: number, seconds: number, note: number, loud: number, side: number, bright: number, fade: number) => {
  const f = hertz(note);
  play(at, seconds, side, (t) => {
    const open = bright * Math.exp(-t * fade);
    let v = 0;
    for (let h = 1; h <= 10 && h * f < 12000; h++)
      v += (Math.sin(2 * Math.PI * f * h * t) / h) * Math.exp(-(h - 1) / Math.max(0.2, open));
    return v * loud * Math.min(1, t * 300) * Math.min(1, (seconds - t) * 60) * Math.exp(-t * fade * 0.5);
  });
};
const pad = (at: number, seconds: number, note: number, side: number) =>
  play(at, seconds + 0.8, side, (t) => {
    const rise = Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (seconds + 0.8 - t) / 0.8));
    const f = hertz(note);
    return (
      (Math.sin(2 * Math.PI * f * t) +
        0.5 * Math.sin(2 * Math.PI * f * 1.004 * t) +
        0.25 * Math.sin(4 * Math.PI * f * 0.998 * t)) *
      0.035 *
      rise
    );
  });

const CHORDS = [
  [45, 60, 64, 67, 71],
  [41, 60, 65, 69, 72],
  [48, 60, 64, 67, 74],
  [43, 59, 62, 67, 71],
];
for (let bar = 0; bar < BARS; bar++) {
  const start = bar * 4 * BEAT;
  const [root, ...notes] = CHORDS[Math.floor(bar / 2) % 4];
  const part = Math.floor(bar / 4);
  if (bar % 2 === 0) notes.forEach((it, i) => pad(start, 4, it, (i - 1.5) * 0.4));
  for (let beat = 0; beat < 4; beat++) {
    const at = start + beat * BEAT;
    if (part !== 2 || bar % 4 === 3) kick(at);
    if (part >= 1 && beat % 2 === 1) clap(at);
    if (part >= 1) hat(at + BEAT / 2, 0.16, 0.035);
    if (part === 3) for (let i = 0; i < 4; i++) hat(at + (i * BEAT) / 4, 0.06, 0.012);
  }
  for (const [step, up] of [
    [0, 0],
    [3, 0],
    [6, 12],
    [8, 0],
    [11, 7],
    [14, 0],
  ])
    saw(start + (step * BEAT) / 4, 0.24, root - 12 + up, 0.26, 0, 2.4, 5);
  if (part >= 1)
    for (let i = 0; i < 16; i++) {
      const note = notes[[0, 1, 2, 3, 2, 1, 3, 2][(i * 3 + bar) % 8]] + 12;
      for (const [late, k] of [
        [0, 1],
        [0.375, 0.4],
        [0.75, 0.17],
      ])
        saw(start + (i * BEAT) / 4 + late, 0.2, note, 0.07 * k, Math.sin(i * 1.7 + late * 9) * 0.7, 1.6 + part, 9);
    }
}
let most = 0;
for (let i = 0; i < size; i++) {
  left[i] = Math.tanh(left[i] * 1.1);
  right[i] = Math.tanh(right[i] * 1.1);
  most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
}
const bytes = Buffer.alloc(44 + size * 4);
bytes.write('RIFF', 0);
bytes.writeUInt32LE(36 + size * 4, 4);
bytes.write('WAVEfmt ', 8);
bytes.writeUInt32LE(16, 16);
bytes.writeUInt16LE(1, 20);
bytes.writeUInt16LE(2, 22);
bytes.writeUInt32LE(RATE, 24);
bytes.writeUInt32LE(RATE * 4, 28);
bytes.writeUInt16LE(4, 32);
bytes.writeUInt16LE(16, 34);
bytes.write('data', 36);
bytes.writeUInt32LE(size * 4, 40);
for (let i = 0; i < size; i++) {
  bytes.writeInt16LE(Math.round((left[i] / most) * 31000), 44 + i * 4);
  bytes.writeInt16LE(Math.round((right[i] / most) * 31000), 46 + i * 4);
}
mkdirSync('public/examples', { recursive: true });
const wav = join(tmpdir(), `ygg-flow-music-${process.pid}.wav`);
writeFileSync(wav, bytes);
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-i',
  wav,
  '-c:a',
  'libvorbis',
  '-q:a',
  '5',
  'public/examples/night-loop.ogg',
]);
rmSync(wav);
console.log(`night-loop.ogg, ${LENGTH} seconds`);
