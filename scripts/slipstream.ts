/**
 * Writes "Slipstream": you follow a bird down a canyon, and it draws silk through the air. Nothing jolts: the flight,
 * the rock and the birds only follow slow curves, and the harmony of the music changes the colors of all of it. It has
 * no shaders. Run it with `node --experimental-strip-types scripts/slipstream.ts`.
 */
import * as edits from '../src/flow/edits.ts';
import { Build, listen, oneOf, rgb, type Ref } from './parts.ts';

const b = new Build('Slipstream');
type Spot = [number, number];
/**
 * An outline by its corners, in the units of the canyon, with up as up. Lines are straight, or bend smoothly through
 * the corners.
 */
function outline(name: string, spots: Spot[], size: number, how: 'straight' | 'round' | 'open') {
  const at = (i: number) =>
    how === 'open' ? spots[Math.min(Math.max(i, 0), spots.length - 1)] : spots[(i + spots.length) % spots.length];
  const say = (it: number[]) => it.map((n) => Number(n.toFixed(4))).join(' ');
  const n = how === 'open' ? spots.length - 1 : spots.length;
  let path = `M${say([spots[0][0], -spots[0][1]])}`;
  const all: Spot[] = [spots[0]];
  for (let i = 0; i < n; i++) {
    const [p, q, r, s] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    if (how === 'straight') {
      path += ` L${say([r[0], -r[1]])}`;
      all.push(r);
      continue;
    }
    const c: Spot = [q[0] + (r[0] - p[0]) / 6, q[1] + (r[1] - p[1]) / 6];
    const d: Spot = [r[0] - (s[0] - q[0]) / 6, r[1] - (s[1] - q[1]) / 6];
    path += ` C${say([c[0], -c[1], d[0], -d[1], r[0], -r[1]])}`;
    // A Path is put in the middle of the picture by how far it reaches, so that has to be known.
    for (let k = 1; k <= 200; k++) {
      const t = k / 200;
      const u = 1 - t;
      all.push(
        [0, 1].map((j) => u * u * u * q[j] + 3 * u * u * t * c[j] + 3 * u * t * t * d[j] + t * t * t * r[j]) as Spot,
      );
    }
  }
  const [low, high] = [Math.min, Math.max].map((f) => [0, 1].map((j) => all.reduce((v, it) => f(v, it[j]), all[0][j])));
  return b.add(
    'path',
    {
      path: how === 'open' ? path : `${path} Z`,
      size: Math.max(high[0] - low[0], high[1] - low[1]) / size,
      x: (low[0] + high[0]) / size / (16 / 9),
      y: (low[1] + high[1]) / size,
    },
    [],
    name,
  );
}

const music = b.add('audio', { file: './examples/night-loop.ogg' }, [], 'Music');
const { harmony } = listen(b, music);
const mouse = b.add('mouse', {}, [], 'Mouse');
/** Follows without a sudden start or a bounce. */
const gently = (it: Ref, name: string, speed = 0.16) => b.add('spring', { speed, bounce: 0 }, [it], name);

// ── The way ──
const SPEED = 10;
const far = b.add('accumulate', { times: 1 }, [b.formula('Speed', { x: String(SPEED) })], 'How far');
const winding = { gap: 0.4, bends: 21, hills: 0.6, length: 52, smooth: 44, seed: 4 };
const route = b.add('route', { ...winding, ahead: 190, behind: 6, coarse: 30 }, [far], 'Route');
const way: Ref = [route, 1];

// ── The colors: eight looks. The harmony picks one of four, and after half a minute one of the other four. ──
const LOOKS = [
  // The rock from dark to bright, the sky from high to low, deep and shallow water, and the silk.
  ['#5a2a22', '#c25a35', '#eb9a62', '#fbe0b4', '#4c9aa6', '#f4d9b4', '#f0b48a', '#0a5a66', '#55d0b4', '#ffd9a0'],
  ['#5c3414', '#c9812e', '#efc069', '#fdf0cc', '#2b93b4', '#cfe6dc', '#f3ead0', '#0b6a7e', '#5fd6c8', '#fff3d0'],
  ['#4a2530', '#b05a5c', '#e69c8c', '#fbdccb', '#6b8fa0', '#f0cfc0', '#f2a98c', '#1d5560', '#8fcabb', '#ffc2a8'],
  ['#2f3a2c', '#6f7d4f', '#b9b37e', '#f1e8c4', '#5f9c8c', '#e6ecc8', '#f6dc9c', '#0f5a48', '#7fd09a', '#f4ffd0'],
  ['#3a2a24', '#9a4f2c', '#4f9a86', '#d9e8cf', '#3d8a8a', '#dfeacb', '#f2c48a', '#0b5558', '#6fdcc0', '#a8f0dc'],
  ['#6a5a4a', '#b59c7c', '#dccbaa', '#fffaea', '#3aa0c8', '#c6e8ea', '#fdf3da', '#0a7c94', '#7be6dc', '#ffffff'],
  ['#3c1712', '#9e3520', '#e0692f', '#ffc46a', '#3a5c70', '#e8a06a', '#ff8a4a', '#123f4c', '#d98a5a', '#ffb060'],
  ['#1f2a33', '#4b6470', '#c8973f', '#f6dc96', '#35606e', '#b9c9b8', '#f5cf86', '#0c3d4c', '#6fb0a8', '#ffe08a'],
];
const PARTS = ['rock1', 'rock2', 'rock3', 'rock4', 'high', 'middle', 'low', 'deep', 'shallow', 'silk'] as const;
const colors = b.part('Colors of the moment', () => {
  const look = b.formula('Which of eight', { x: 'a + 4 * (floor(t / 32) % 2)' }, [harmony]);
  const lines = Object.fromEntries(
    PARTS.flatMap((key, p) =>
      [0, 1, 2].map((c) => [`${key}${'rgb'[c]}`, oneOf(LOOKS.map((it) => Number(rgb(it[p])[c].toFixed(3))))]),
    ),
  );
  return gently(b.formula('Colors of each', lines, [look]), 'Slowly', 0.13);
});
const dye = (to: number, key: string, name: (typeof PARTS)[number]) =>
  [0, 1, 2].forEach((c) => b.drive(to, key, colors, 1, PARTS.indexOf(name) * 3 + c, c));
const BLACK = '#000000';
const sky = b.add('gradient', { from: BLACK, middle: BLACK, to: BLACK, angle: 90 }, [], 'Sky');
dye(sky, 'from', 'high');
dye(sky, 'middle', 'middle');
dye(sky, 'to', 'low');

// ── The rock: images that become its layers ──
const [rock, relief] = b.part('Rock', () => {
  const height = b.add('gradient', { from: '#000000', middle: '#808080', to: '#ffffff', angle: 0 }, [], 'How high');
  const bends = b.add('noise', { scale: 1.6, speed: 0, detail: 3, seed: 8 }, [], 'Bends in the layers');
  const layers = b.add('blend', { mode: 'Add', amount: 0.1 }, [height, bends], 'Bent layers');
  const stripes = b.add(
    'recolor',
    { one: '#ffffff', two: '#c9ab92', three: '#fff8ec', four: '#a98770', repeat: 16 },
    [layers],
    'Thin layers',
  );
  const color = b.add(
    'recolor',
    { one: BLACK, two: BLACK, three: BLACK, four: BLACK, repeat: 6 },
    [
      b.add(
        'blur',
        { size: 0.005 },
        [b.add('style', { how: 'Few colors', steps: 40 }, [layers], 'Layer by layer')],
        'Soft edges',
      ),
    ],
    'Color of each layer',
  );
  ['one', 'two', 'three', 'four'].forEach((key, i) => dye(color, key, `rock${i + 1}` as 'rock1'));
  const ledges = b.add(
    'recolor',
    { one: '#000000', two: '#707070', three: '#c0c0c0', four: '#ffffff', repeat: 15 },
    [layers],
    'Ledges',
  );
  const grain = b.add('noise', { scale: 14, speed: 0, detail: 5, seed: 3, contrast: 1.2 }, [], 'Grain');
  return [
    b.add(
      'blend',
      { mode: 'Multiply', amount: 0.75 },
      [color, b.add('blend', { mode: 'Multiply', amount: 0.25 }, [stripes, grain], 'Thin layers and grain')],
      'Rock',
    ),
    b.add('blend', { mode: 'Over', amount: 0.2 }, [ledges, grain], 'What sticks out'),
  ];
});

// ── The canyon ──
const SIZE = 18;
const canyon = b.part('Canyon', () => {
  // Cliffs with a ledge halfway, where the water of the falls comes from.
  const walls = outline(
    'Walls',
    [
      [-17, 13.6],
      [-13.6, 12.9],
      [-12, 11.4],
      [-11.4, 8.9],
      [-10.6, 7.2],
      [-8.7, 6.7],
      [-7.8, 5.4],
      [-7.4, 2.8],
      [-6.7, 0.6],
      [-5.8, -1],
      [-4.2, -2.1],
      [-2, -2.6],
      [0, -2.7],
      [2.1, -2.6],
      [4.4, -2],
      [5.9, -0.9],
      [6.8, 0.8],
      [7.5, 3],
      [7.9, 5.6],
      [9, 6.9],
      [10.9, 7.5],
      [11.7, 9.2],
      [12.3, 11.8],
      [13.9, 13.4],
      [17, 14],
    ],
    SIZE,
    'open',
  );
  const stone = b.add(
    'sweep',
    { size: SIZE, corners: 74, uneven: 0.6, scale: 10, tile: 15, slide: 0, seed: 2 },
    [walls, route],
    'Canyon',
  );
  b.drive(stone, 'slide', way);
  return b.add(
    'material',
    { own: false, rough: 0.9 },
    [b.add('relief', { amount: 0.05, level: 0.5 }, [b.add('wrap', {}, [stone, rock]), relief], 'Ledges')],
    'Stone',
  );
});
const river = b.part('River', () => {
  const bed = b.add(
    'sweep',
    { size: SIZE, corners: 16, tile: 10, slide: 0 },
    [
      outline(
        'Water line',
        [
          [-7, -1.72],
          [7, -1.72],
        ],
        SIZE,
        'open',
      ),
      route,
    ],
    'River',
  );
  b.drive(bed, 'slide', way);
  const noise = b.add(
    'blend',
    { mode: 'Over', amount: 0.35 },
    [
      b.add('noise', { scale: 5, speed: 0.35, detail: 2, seed: 6 }, [], 'Swell'),
      b.add('noise', { scale: 16, speed: 0.6, detail: 2 }, [], 'Ripples'),
    ],
    'Swell and ripples',
  );
  // It is calm where the image starts again, so that no line shows there.
  const surface = b.add(
    'blend',
    { mode: 'Over' },
    [
      b.add('gradient', { from: '#808080', middle: '#808080', to: '#808080' }, [], 'Still water'),
      b.add('crop', { left: 0, right: 0, top: 0, bottom: 0, soft: 0.2 }, [noise], 'Calm at its ends'),
    ],
    'Surface',
  );
  const depth = b.add('gradient', { from: BLACK, middle: BLACK, to: BLACK, angle: 0 }, [], 'Deep in the middle');
  dye(depth, 'from', 'shallow');
  dye(depth, 'middle', 'deep');
  dye(depth, 'to', 'shallow');
  return b.add(
    'material',
    { own: false, rough: 0.12 },
    [b.add('relief', { amount: 0.075, level: 0.5 }, [b.add('wrap', {}, [bed, depth]), surface], 'Waves')],
    'Water',
  );
});

// ── What stands along the way: each eighth unit is a place, and its number says what is there ──
const [arches, buttes, falls] = b.part('Along the way', () => {
  const places = b.add('route', { ...winding, ahead: 190, behind: 16, every: 20 }, [far], 'Places');
  /** Where something stands: `out` to the right of the middle, `up` from the way, and only where `there` is true. */
  const spots = (name: string, there: string, out: string, up: string, size: string) =>
    b.add(
      'formulaPoints',
      {
        code: [
          'k = floor((a + n * 8) / 8 + 0.5)',
          `out = ${out}`,
          `size = (${there}) * (${size})`,
          `y = y + ${up}`,
          'x = x - out * dz',
          'z = z + out * dx',
        ].join('\n'),
      },
      [places, [places, 1]],
      name,
    );
  const upright = b.add('transform', { turn: 90, edges: 'Mirror', scale: 1.2 }, [rock], 'Layers that lie flat');
  const round = (name: string) =>
    outline(
      name,
      Array.from(
        { length: 12 },
        (_, i) =>
          [Math.cos((i / 12) * 2 * Math.PI) * (i % 3 ? 1 : 1.12), Math.sin((i / 12) * 2 * Math.PI) * 0.9] as Spot,
      ),
      4,
      'round',
    );
  const stone = (mesh: number, image: Ref) =>
    b.add('material', { own: false, rough: 0.9 }, [b.add('wrap', {}, [mesh, image])], 'Stone');

  const arch = b.part('Arch', () =>
    stone(
      b.add(
        'sweep',
        { size: 4, corners: 40, uneven: 0.5, scale: 6, tile: 12, seed: 5 },
        [
          round('Thick'),
          b.add(
            'formulaPoints',
            {
              count: 90,
              code:
                's = i\n' +
                'x = -11.5 * cos(s * pi)\n' +
                'y = -3 + 11.6 * pow(sin(s * pi), 0.7)\n' +
                'z = 0.9 * sin(s * 5)\n' +
                'size = 1.5 + 2 * pow(abs(2 * s - 1), 2.5) + 0.15 * sin(s * 7)',
            },
            [],
            'From side to side',
          ),
        ],
        'Arch',
      ),
      rock,
    ),
  );
  // A block of rock with steep sides, a step halfway and a flat top, where a few pines stand.
  const butte = b.part('Butte', () => {
    const radii = [1.2, 0.86, 1.12, 0.8, 1.02, 1.28, 0.9, 1.1, 0.84, 1.16, 0.92];
    const around = outline(
      'Not quite round',
      radii.map(
        (far, i) => [Math.cos((i / 11) * 2 * Math.PI) * far, Math.sin((i / 11) * 2 * Math.PI) * far * 1.25] as Spot,
      ),
      4,
      'round',
    );
    const up = b.add(
      'formulaPoints',
      {
        count: 110,
        code:
          's = i\n' +
          'y = 6.4 * min(s / 0.9, 1) + 0.2 * max(s - 0.9, 0)\n' +
          'top = clamp((s - 0.89) / 0.11, 0, 1)\n' +
          'size = (1.05 + 0.75 * pow(max(1 - s * 3.6, 0), 1.6) - 0.3 * smoothstep(0.5, 0.56, s) - 0.06 * ' +
          'smoothstep(0.24, 0.27, s) - 0.07 * smoothstep(0.7, 0.73, s)) * pow(max(1 - top * top, 0), 0.5)',
      },
      [],
      'From the ground up',
    );
    const rocky = stone(
      b.add('sweep', { size: 4, corners: 60, uneven: 0.3, scale: 1.7, tile: 9, seed: 9 }, [around, up], 'Block'),
      upright,
    );
    const needles = b.add(
      'sweep',
      { size: 4, corners: 18, uneven: 0.05, scale: 0.12, seed: 3 },
      [
        round('Trunk to tips'),
        b.add(
          'formulaPoints',
          {
            count: 110,
            code:
              's = i\n' +
              'y = 1.5 * s\n' +
              'size = 0.27 * pow(1 - s, 0.85) * smoothstep(0.06, 0.16, s) * (0.62 + 0.38 * fract(-s * 11)) + ' +
              '0.022 * (1 - s)',
          },
          [],
          'Branches in rows',
        ),
      ],
      'Pine',
    );
    const pines = [
      [0.1, -0.35, 1],
      [-0.38, 0.12, 0.74],
      [0.36, 0.3, 0.84],
      [-0.12, 0.55, 0.6],
      [0.3, -0.1, 0.5],
    ].map(([x, z, scale]) => b.add('moveMesh', { x, y: 6.3, z, scale }, [needles], 'One pine'));
    const green = b.add(
      'material',
      { color: '#2f5a3a', rough: 0.95 },
      [b.add('joinMeshes', {}, [b.add('joinMeshes', {}, pines.slice(0, 3)), b.add('joinMeshes', {}, pines.slice(3))])],
      'Green',
    );
    return b.add('joinMeshes', {}, [rocky, green], 'Rock and pines');
  });
  // Water that falls from the ledge, on the right side. The threads in it move down, and what is dark between them is
  // clear.
  const fall = b.part('Falling water', () => {
    const threads = b.add(
      'recolor',
      { one: '#8fc4cc', two: '#d4ecec', three: '#ffffff', four: '#ffffff', repeat: 1 },
      [b.add('noise', { scale: 15, speed: 0, detail: 4, seed: 12, contrast: 1.6 }, [], 'Threads of water')],
      'White water',
    );
    const line = b.add(
      'formulaPoints',
      {
        count: 40,
        code: 's = i\nx = 0.9 * (1 - s) + 3.6 * pow(1 - s, 2.6)\ny = 8.9 - 8.9 * pow(s, 1.5)\nsize = 1 + 0.55 * s',
      },
      [],
      'How it falls',
    );
    const sheet = b.add(
      'sweep',
      { size: 4, corners: 20, tile: 7, slide: 0 },
      [
        outline(
          'Broad and bent',
          [
            [-1.1, -0.7],
            [-0.75, 0.25],
            [0, 0.6],
            [0.75, 0.25],
            [1.1, -0.7],
          ],
          4,
          'open',
        ),
        line,
      ],
      'Sheet',
    );
    b.drive(sheet, 'slide', b.formula('Down', { x: '-t * 5' }));
    return b.add(
      'material',
      { own: false, rough: 0.4, glow: 0.1, clear: 0.12 },
      [b.add('wrap', {}, [sheet, threads])],
      'Water',
    );
  });
  const mirrored = b.add('moveMesh', { turnY: 180 }, [fall], 'On the left');
  const along = (name: string, mesh: number, points: number, vary = 0) =>
    b.add('copies', { size: 1, face: true, vary }, [mesh, points], name);
  return [
    along(
      'Arches',
      arch,
      spots('Where arches are', '(k % 11 < 0.5) * (random(k) > 0.2)', '0', '0', '0.95 + 0.25 * random(k + 0.5)'),
    ),
    along(
      'Buttes',
      butte,
      spots(
        'Where buttes are',
        '(k % 11 > 1.5) * (random(k + 0.1) > 0.45)',
        '(4.3 + 0.7 * random(k + 0.2)) * sign(random(k + 0.3) - 0.5)',
        '-2.7',
        '0.6 + 0.6 * random(k + 0.4)',
      ),
      1,
    ),
    b.add(
      'joinMeshes',
      {},
      [
        along(
          'Falls on the right',
          fall,
          spots(
            'Where they fall on the right',
            '(k % 9 > 3.5) * (k % 9 < 4.5)',
            '5',
            '-1.75',
            '0.95 + 0.1 * random(k)',
          ),
        ),
        along(
          'Falls on the left',
          mirrored,
          spots(
            'Where they fall on the left',
            '(k % 13 > 7.5) * (k % 13 < 8.5)',
            '-5',
            '-1.75',
            '0.95 + 0.1 * random(k)',
          ),
        ),
      ],
      'All falls',
    ),
  ];
});
const land = b.add('joinMeshes', {}, [canyon, arches, buttes], 'All the rock');

// ── The bird ──
const steer = gently(
  b.formula(
    'Where to',
    { x: 'a * 0.9 + 0.95 * sin(t * 0.42) + 0.4 * sin(t * 0.67 + 1)', y: '0.1 + a2 * 0.5 + 0.4 * sin(t * 0.36)' },
    [mouse],
  ),
  'Where the bird is',
  0.25,
);
const lean = gently(
  b.formula('Lean', { side: '-2 * a3 - 14 * b', up: 'b2 * 14' }, [way, b.add('change', { amount: 1 }, [steer])]),
  'Leans',
  0.3,
);
/**
 * Where a wing is at `s`, from the body at 0 to the tip at 1. It beats for a while and then glides, and the tip comes a
 * little later than the arm.
 */
const wing = (side: number, late: number) => ({
  lift: `(0.09 + 0.3 * smoothstep(-0.5, 0.8, sin(t * 0.37 + ${late}))) * sin(t * 4.2 + ${late} - s * 1.3)`,
  x: `${side} * (0.03 + 1.3 * s * (1 - 0.25 * lift * lift))`,
  y: '0.02 + 0.13 * sin(s * 2.6) + lift * pow(s, 1.35) * 0.95',
  z: '-0.2 * sin(min(s * 2.1, 1.571)) + 0.62 * pow(s, 2.3) - 0.02',
});
/** A bird of smooth curves: outlines that are swept along lines of points. */
const makeBird = (name: string, late: number, fine: number) =>
  b.part(name, () => {
    const feathers = b.part('Feathers', () => {
      const shade = b.add(
        'gradient',
        { from: '#fffdf6', middle: '#eef0ee', to: '#22303a', angle: 90 },
        [],
        'White to dark',
      );
      return b.add(
        'blend',
        { mode: 'Multiply', amount: 0.2 },
        [
          shade,
          b.add(
            'recolor',
            { one: '#ffffff', two: '#f4f0ea', three: '#8d979c', four: '#ffffff', repeat: 34 },
            [b.add('gradient', { from: BLACK, middle: '#808080', to: '#ffffff', angle: 90 }, [], 'Along the wing')],
            'Each feather',
          ),
        ],
        'Feathers',
      );
    });
    const wings = [1, -1].map((side) => {
      const line = b.add(
        'formulaPoints',
        {
          count: fine,
          code: Object.entries({
            s: 'i',
            ...wing(side, late),
            size:
              '0.46 * (0.5 + 0.5 * smoothstep(-0.02, 0.16, s)) * pow(1 - pow(s, 2.6), 0.8) * (1 - 0.35 * s) * ' +
              '(1 - 0.13 * s * abs(sin(s * 34)))',
          })
            .map(([k, v]) => `${k} = ${v}`)
            .join('\n'),
        },
        [],
        'Line of the wing',
      );
      const slim = outline(
        'Wing from its side',
        (
          [
            [0, 0],
            [0.06, 0.035],
            [0.25, 0.075],
            [0.6, 0.05],
            [1, 0],
            [0.6, 0.022],
            [0.25, 0.01],
            [0.05, -0.016],
          ] as Spot[]
        ).map(([x, y]) => [x * side, y] as Spot),
        2,
        'round',
      );
      return b.add('wrap', {}, [
        b.add('sweep', { size: 2, corners: 20, tile: 1.55 }, [slim, line], side > 0 ? 'Right wing' : 'Left wing'),
        feathers,
      ]);
    });
    const round = outline(
      'Round',
      Array.from(
        { length: 12 },
        (_, i) => [Math.cos((i / 12) * 2 * Math.PI), Math.sin((i / 12) * 2 * Math.PI) * 0.92] as Spot,
      ),
      4,
      'round',
    );
    const body = b.add(
      'sweep',
      { size: 4, corners: 22 },
      [
        round,
        b.add(
          'formulaPoints',
          {
            count: 56,
            code:
              's = i\n' +
              'head = (s - 0.2) / 0.09\n' +
              'chest = (s - 0.5) / 0.24\n' +
              'z = -0.58 + 1.25 * s\n' +
              'y = 0.035 - 0.03 * sin(s * 3.1)\n' +
              'size = min(1, s * 14) * smoothstep(1.02, 0.7, s) * (0.036 * exp(-head * head) + 0.1 * exp(-chest ' +
              '* chest) + 0.012)',
          },
          [],
          'From beak to tail',
        ),
      ],
      'Body',
    );
    const thin = outline(
      'Thin',
      [
        [-1, 0],
        [0, 0.12],
        [1, 0],
        [0, -0.12],
      ],
      4,
      'round',
    );
    const tail = [1, 0.45, -0.45, -1].map((side) =>
      b.add(
        'sweep',
        { size: 4, corners: 10 },
        [
          thin,
          b.add(
            'formulaPoints',
            {
              count: 16,
              code:
                `s = i\nlong = ${Math.abs(side) === 1 ? 0.85 : 0.42}\nz = 0.28 + long * s\n` +
                `x = ${side} * (0.02 + 0.16 * s + 0.05 * s * s)\n` +
                `y = 0.02 + 0.03 * sin(t * 2 + ${late} - s * 3) * s\n` +
                'size = 0.045 * (1 - pow(s, 3)) * (1 - 0.6 * s)',
            },
            [],
            'Line of the feather',
          ),
        ],
        'Tail feather',
      ),
    );
    return b.add(
      'joinMeshes',
      {},
      [
        b.add('joinMeshes', {}, [
          ...wings,
          b.add(
            'material',
            { color: '#eae5da', rough: 0.6 },
            [
              b.add('joinMeshes', {}, [
                body,
                b.add('joinMeshes', {}, tail.slice(0, 2)),
                b.add('joinMeshes', {}, tail.slice(2)),
              ]),
            ],
            'White',
          ),
        ]),
      ],
      name,
    );
  });
const BIG = 1.25;
const bird = b.add('moveMesh', { scale: BIG }, [makeBird('Bird', 0, 100)], 'The one you follow');
b.drive(bird, 'x', steer);
b.drive(bird, 'y', steer, 1, 1);
b.drive(bird, 'turnZ', lean);
b.drive(bird, 'turnX', lean, 1, 1);

// ── The silk: veils from the tips of the wings and of the tail, which fade into the air ──
const silk = b.part('Silk', () => {
  const thread = b.add(
    'recolor',
    { one: '#ffffff', two: '#dcd4cc', three: '#ffffff', four: '#eee8e2', repeat: 3 },
    [b.add('gradient', { from: BLACK, middle: '#808080', to: '#ffffff', angle: 0 }, [], 'Across')],
    'Threads',
  );
  const color = b.add(
    'gradient',
    { from: '#ffffff', middle: BLACK, to: BLACK, angle: 90 },
    [],
    'White, then the color of the moment',
  );
  dye(color, 'middle', 'silk');
  dye(color, 'to', 'silk');
  const cloth = b.add(
    'crop',
    { left: 0, right: 0, top: 0, bottom: 0, soft: 0.42 },
    [b.add('blend', { mode: 'Multiply', amount: 1 }, [color, thread], 'Cloth')],
    'Clear at its edges',
  );
  const flat = outline(
    'Flat',
    [
      [-1, 0],
      [1, 0],
    ],
    4,
    'open',
  );
  const veils = [1, -1].flatMap((side) =>
    [
      ['Tip of the wing', 0, 0.8],
      ['Tail', 2.6, 0.5],
    ].map(([from, late, broad]) => {
      const code =
        from === 'Tail'
          ? [`x = ${side} * 0.23`, 'y = 0.02', 'z = 1.05']
          : ['s = 0.96', ...Object.entries(wing(side, 0)).map(([k, v]) => `${k} = ${v}`)];
      const start = b.add(
        'movePoints',
        { scale: BIG },
        [b.add('formulaPoints', { count: 1, code: code.join('\n') }, [], String(from))],
        'At the bird',
      );
      b.drive(start, 'x', steer);
      b.drive(start, 'y', steer, 1, 1);
      b.drive(start, 'turnZ', lean);
      b.drive(start, 'turnX', lean, 1, 1);
      const was = b.add('trails', { length: 60, every: 1, shrink: 0, z: SPEED }, [start], 'Where it was');
      // All goes by how far behind the bird it is, so that nothing jumps when the oldest points go.
      const flow = b.add(
        'formulaPoints',
        {
          code: [
            'far = max(z - 0.3, 0)',
            'soft = smoothstep(0, 3.5, far)',
            `wave = z * 1.15 - t * 5.5 + ${late} + ${side}`,
            'x = mix(x, a + (x - a) * 0.55, soft) + soft * 0.26 * sin(wave)',
            'y = y + soft * (0.24 * sin(wave * 0.83 + 1) - 0.05)',
            `size = ${broad} * (0.012 + 0.2 * smoothstep(0, 2.6, far)) * (0.8 + 0.2 * sin(wave * 0.7))`,
          ].join('\n'),
        },
        [was, steer],
        'How the silk flows',
      );
      return b.add('sweep', { size: 4, corners: 12, tile: 6.4, slide: 0.9 }, [flat, flow], 'Veil');
    }),
  );
  return b.add(
    'material',
    { own: false, rough: 0.5, glow: 0.18, clear: 0.12 },
    [
      b.add('wrap', {}, [
        b.add('joinMeshes', {}, [b.add('joinMeshes', {}, veils.slice(0, 2)), b.add('joinMeshes', {}, veils.slice(2))]),
        cloth,
      ]),
    ],
    'Silk',
  );
});

// ── The others are always there, and slowly change places ──
const others = b.part('The others', () =>
  b.add(
    'joinMeshes',
    {},
    [2.1, 4.4].map((late, k) => {
      const places = b.add(
        'formulaPoints',
        {
          count: 4,
          code:
            `k = n * 2 + ${k}\nx = 3 * sin(k * 2.4 + t * 0.16)\ny = 1.3 + 0.9 * sin(k * 1.7 + t * 0.21)\n` +
            `z = -5 - k * 2.2 + 2.5 * sin(t * 0.13 + k)\nsize = 0.8 + 0.2 * sin(k * 5)`,
        },
        [],
        'Their places',
      );
      return b.add('copies', { size: 0.62 }, [makeBird(`Another bird ${k + 1}`, late, 34), places], 'Four of them');
    }),
    'All the others',
  ),
);

// ── The picture ──
const sun = b.formula('Sun', { x: 'a2' }, [way]);
const flying = b.add('joinMeshes', {}, [bird, others], 'Birds');
const follow = gently(
  b.formula('Follows', { x: 'a * 0.45', y: 'a2 * 0.35', roll: 'b3 * 0.5' }, [steer, way]),
  'The camera follows',
  0.1,
);
/** The camera, and the same one for what the water mirrors. */
const film = (name: string, more: Record<string, number | boolean>, meshes: (Ref | number | null)[]) => {
  const it = b.add(
    'render',
    {
      around: 0,
      above: 17,
      distance: 4.4,
      lens: 60,
      light: 42,
      shade: 0.24,
      power: 0.82,
      behind: true,
      mirrors: 1,
      fog: 0.015,
      fogFrom: 14,
      lookUp: 0.3,
      roll: 0,
      ...more,
    },
    [...meshes, null, sky],
    name,
  );
  b.drive(it, 'light', sun);
  b.drive(it, 'lookAcross', follow);
  b.drive(it, 'lookUp', follow, 1, 1);
  b.drive(it, 'roll', follow, 1, 2);
  return it;
};
const mirror = film('What the water mirrors', { shadows: 0, mirrored: true, mirrorAt: -1.72, sharp: 0.5 }, [
  land,
  b.add('joinMeshes', {}, [flying, falls], 'Birds and falls'),
]);
const water = b.add('reflect', { amount: 2, bend: 0.6 }, [river, mirror], 'Mirror of the river');
const view = film('Camera', { shadows: 0.7, shadowReach: 17 }, [
  land,
  b.add('joinMeshes', {}, [water, b.add('joinMeshes', {}, [flying, falls]), silk], 'River, birds, falls and silk'),
]);
const ends = [
  b.add('screen', {}, [view], 'Screen'),
  b.add('speaker', { volume: 0.7 }, [music], 'Speaker'),
  b.add('record', {}, [view, music], 'Record'),
];

// What listens to the parts of the music that this one doesn't use goes.
const needed = new Set<number>(ends);
const all = new Map(b.flow.nodes.map((it) => [it.id, it]));
for (const id of needed) {
  const it = all.get(id)!;
  [
    ...Object.values(it.inputs).map((from) => from.node),
    ...it.drives.map((d) => d.from.node),
    ...(it.within === undefined ? [] : [it.within]),
  ].forEach((from) => needed.add(from));
}
b.flow = edits.remove(
  b.flow,
  b.flow.nodes.filter((it) => !needed.has(it.id)).map((it) => it.id),
);
b.write('slipstream');
