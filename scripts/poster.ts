/**
 * Writes "Poster": the word LOOP, printed in two inks that lie over each other. Each chord is another layout. It has no
 * shaders. Run it with `node --experimental-strip-types scripts/poster.ts`.
 */
import * as edits from '../src/flow/edits.ts';
import { Build, listen, oneOf, rgb } from './parts.ts';

const b = new Build('Poster');
const PINK = '#ff4f8b';
const GREEN = '#0c5a3c';
const PAPER = '#e6e2fb';
const WHITE = '#ffffff';
const music = b.add('audio', { file: './examples/night-loop.ogg' }, [], 'Music');
const { kick, bass, harmony, melody, hats, calm } = listen(b, music);

// ── Four layouts, one for each harmony ──
const place = (name: string, all: Record<string, number[]>, speed = 1.5) =>
  b.part(`Where ${name} goes`, () =>
    b.add(
      'spring',
      { speed, bounce: 0.42 },
      [
        b.formula('In each layout', Object.fromEntries(Object.entries(all).map(([key, it]) => [key, oneOf(it)])), [
          harmony,
        ]),
      ],
      name,
    ),
  );
const forL = place(
  'L',
  { x: [-0.74, -0.7, -0.42, -0.67], y: [0.12, 0.44, 0.02, 0], size: [0.86, 0.42, 0.36, 1.06], turn: [0, 0, 0, 0] },
  1.7,
);
const forO = place(
  'the first O',
  { x: [-0.25, -0.3, -0.42, -0.02], y: [0.12, 0.2, 0.02, 0.48], size: [0.56, 0.32, 0.86, 0.3] },
  1.4,
);
const forO2 = place(
  'the second O',
  { x: [0.27, 0.16, 0.46, -0.02], y: [0.12, -0.06, 0.02, -0.4], size: [0.56, 0.32, 0.86, 0.3] },
  1.2,
);
const forP = place('P', { x: [0.76, 0.6, 0.46, 0.66], y: [0.12, -0.3, 0.02, 0], size: [0.86, 0.42, 0.36, 1.06] }, 1.5);
const forBand = place(
  'the band',
  { x: [0, 0, 0, 0], y: [-0.74, -0.8, -0.8, -0.82], turn: [-5, 0, 4, 0], word: [0.62, -0.72, -0.66, -0.02] },
  1,
);

// ── The pink plate ──
const pink = (it: number, name: string) => b.add('fill', { color: PINK }, [it], name);
const letterL = b.part('L, bass', () => {
  // Two bars, so that the bass can make the foot longer.
  const at = b.formula(
    'Its bars',
    {
      stemX: 'a - a3 * 0.135',
      y: 'a2',
      stemW: 'a3 * 0.24',
      stemH: 'a3 * 0.9',
      footX: 'a - a3 * 0.27 + (a3 * (0.36 + 0.5 * b)) * 0.5625',
      footY: 'a2 - a3 * 0.8',
      footW: 'a3 * (0.36 + 0.5 * b)',
      footH: 'a3 * 0.17',
    },
    [forL, bass],
  );
  const bar = (from: number, name: string) => {
    const it = b.add('rectangle', { width: 0, height: 0, x: 0, y: 0 }, [], name);
    ['x', 'y', 'width', 'height'].forEach((key, i) =>
      b.drive(
        it,
        key,
        at,
        1,
        [
          [0, 1, 2, 3],
          [4, 5, 6, 7],
        ][from][i],
      ),
    );
    return it;
  };
  return pink(b.add('combine', { how: 'Join them' }, [bar(0, 'Stem'), bar(1, 'Foot')]), 'L');
});
const ring = (name: string, place_: number, beat: number | null) =>
  b.part(name, () => {
    const size = b.formula(
      'As large as',
      {
        across: beat === null ? 'a3' : 'a3 * (1 + 0.22 * b)',
        thick: beat === null ? 'a3 * 0.38' : 'a3 * (0.38 + 0.2 * b)',
      },
      [place_, beat],
    );
    const it = b.add('ellipse', { width: 0, height: 0 }, [], 'O');
    const line = b.add('outline', { color: PINK, width: 0 }, [it], 'Ring');
    b.drive(it, 'x', place_);
    b.drive(it, 'y', place_, 1, 1);
    b.drive(it, 'width', size);
    b.drive(it, 'height', size);
    b.drive(line, 'width', size, 1, 1);
    return line;
  });
const firstO = ring('First O, kick', forO, kick);
const secondO = ring('Second O', forO2, null);
const letterP = b.part('P', () => {
  const it = b.add('words', { text: 'P', font: 'Anton', size: 0 }, [], 'P');
  b.drive(it, 'x', forP);
  b.drive(it, 'y', forP, 1, 1);
  b.drive(it, 'size', forP, 1, 2);
  return pink(it, 'P');
});
const word = b.add('words', { text: 'NIGHT', font: 'Anton', size: 0.16, y: 0 }, [], 'NIGHT');
b.drive(word, 'x', forBand, 1, 3);
b.drive(word, 'y', b.formula('On the band', { y: 'a2 - a4 * 0.155 * a3 / 5' }, [forBand]));
b.drive(word, 'turn', forBand, 1, 2);
// The word is left out of both plates, so it has the color of the paper.
const gap = b.add('fill', { color: WHITE }, [word], 'Left out');
const pinkPlate = b.add('shapeLayers', {}, [letterL, firstO, secondO, letterP], 'Pink plate');

// ── The green plate ──
const dots = b.part('Dots, hi-hats', () => {
  const dot = b.add('ellipse', { width: 0.017, height: 0.017 }, [], 'Dot');
  b.drive(dot, 'width', hats, 0.013);
  b.drive(dot, 'height', hats, 0.013);
  const many = b.add(
    'shapeCopies',
    { how: 'In a grid', count: 1, rows: 1, across: 0.03, up: 0.03, turn: 22 },
    [b.add('fill', { color: GREEN }, [dot])],
    'Many',
  );
  const where = b.formula(
    'Over the first O',
    { x: 'a + 0.03', y: 'a2 - 0.05', size: 'a3 * 1.42', many: '2 * ceil(a3 * 0.71 / 0.03) + 1' },
    [forO],
  );
  const round = b.add('ellipse', { width: 0, height: 0 }, [], 'Only here');
  ['x', 'y', 'width', 'height'].forEach((key, i) => b.drive(round, key, where, 1, Math.min(i, 2)));
  // Only as many dots as the circle needs. An odd number keeps one in its middle.
  ['x', 'y'].forEach((key, i) => b.drive(many, key, where, 1, i));
  ['count', 'rows'].forEach((key) => {
    b.flow = edits.set(b.flow, many, key, 0);
    b.drive(many, key, where, 1, 3);
  });
  return b.add('shapeMask', {}, [many, round], 'Dots');
});
const mouse = b.add('mouse', {}, [], 'Mouse');
const pupil = b.part('Dot in the O, melody', () => {
  const look = b.add(
    'spring',
    { speed: 1.6, bounce: 0.35 },
    [b.formula('Look', { x: 'a * 0.22', y: 'b - 0.5' }, [mouse, melody])],
    'Look',
  );
  const where = b.formula('In the second O', { x: 'a + b * a3 * 0.6', y: 'a2 + b2 * a3 * 0.95', size: 'a3 * 0.6' }, [
    forO2,
    look,
  ]);
  const it = b.add('ellipse', { width: 0, height: 0 }, [], 'Dot');
  ['x', 'y', 'width', 'height'].forEach((key, i) => b.drive(it, key, where, 1, Math.min(i, 2)));
  return b.add('fill', { color: GREEN }, [it], 'Green');
});
const band = b.part('Band', () => {
  const it = b.add('rectangle', { width: 4, height: 0.2, y: 0 }, [], 'Band');
  b.drive(it, 'y', forBand, 1, 1);
  b.drive(it, 'turn', forBand, 1, 2);
  return b.add('fill', { color: GREEN }, [it], 'Green');
});
const greenPlate = b.add('shapeLayers', {}, [dots, pupil, band, gap], 'Green plate');

// ── The press ──
const sheet = (color: string, name: string) => b.add('gradient', { from: color, middle: color, to: color }, [], name);
const white = sheet(WHITE, 'White');
const paper = sheet(PAPER, 'Paper');
// Each chord also has a paper of its own.
const tint = b.add(
  'smooth',
  { rise: 0.35, fall: 0.35 },
  [
    b.formula(
      'Another paper',
      Object.fromEntries(
        [0, 1, 2].map((c) => [
          'rgb'[c],
          oneOf([PAPER, '#ffe45c', '#cdeedd', '#ffd9cf'].map((it) => Number((rgb(it)[c] - rgb(PAPER)[c]).toFixed(3)))),
        ]),
      ),
      [harmony],
    ),
  ],
  'Paper color',
);
for (const key of ['from', 'middle', 'to']) [0, 1, 2].forEach((c) => b.drive(paper, key, tint, 1, c, c));
const print = (name: string, plate: number, moves: (it: number) => void) =>
  b.part(name, () => {
    const it = b.add(
      'transform',
      {},
      [b.add('blend', { mode: 'Over' }, [white, plate], 'Plate on white')],
      'Where it lands',
    );
    moves(it);
    return b.add('blend', { mode: 'Over' }, [white, it], name);
  });
const pinkInk = print('Pink ink', b.add('shapeLayers', {}, [pinkPlate, gap], 'Pink, without the word'), (it) =>
  b.keys(it, 'x', [
    [0, -2.1],
    [1.5, 0],
    [125, 0],
    [126.6, 2.1],
  ]),
);
// In the quiet part the green ink slips, and the drums put it back.
const slip = b.add(
  'spring',
  { speed: 2.4, bounce: 0.45 },
  [b.formula('Slip', { x: 'a * 0.085', y: 'a * 0.03', turn: 'a * -2.6' }, [calm])],
  'Out of place',
);
const slipped = b.add('shapeCopies', { how: 'In a line', count: 1 }, [greenPlate], 'Green, out of place');
['x', 'y', 'turn'].forEach((key, i) => b.drive(slipped, key, slip, 1, i));
const greenInk = print('Green ink', slipped, (it) => {
  b.keys(it, 'y', [
    [0, -2.1],
    [2, -2.1],
    [3.6, 0],
    [126, 0],
    [127.6, 2.1],
  ]);
});
const once = b.add('blend', { mode: 'Multiply' }, [paper, pinkInk], 'First print');
const twice = b.add('blend', { mode: 'Multiply' }, [once, greenInk], 'Second print');
b.add('screen', {}, [twice], 'Screen');
b.add('speaker', { volume: 0.7 }, [music], 'Speaker');
b.add('record', {}, [twice, music], 'Record');
b.write('poster');
