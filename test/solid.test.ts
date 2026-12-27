import assert from 'node:assert/strict';
import test from 'node:test';
import * as edits from '../src/flow/edits.ts';
import { flowOf, openFake } from './fake.ts';

test('Extrude: a box has two lids, four sides and a round edge, and a ring keeps its hole', async () => {
  const it = await openFake();
  const flow = flowOf(
    ['rectangle', { width: 0.5, height: 0.5, corners: 0 }],
    ['extrude', { bevel: 0, size: 2, depth: 0.5 }, [[1, 0]]],
  );
  it.setFlow(flow);
  it.run([2], 0);
  // The summary of a mesh: its kind, parts, corners, triangles.
  const box = it.list(2);
  it.setFlow(edits.set(flow, 2, 'bevel', 0.05));
  it.run([2], 0.1);
  const round = it.list(2);
  const [corners, sides] = [box.slice(1), round.slice(1)];
  assert.ok(corners.includes(12), `12 triangles: ${box}`);
  assert.ok(sides.includes(4 + 4 * 9 * 2), `76 triangles: ${round}`);
  const ring = flowOf(
    ['ellipse', { width: 0.6, height: 0.6 }],
    ['ellipse', { width: 0.3, height: 0.3 }],
    [
      'combine',
      { how: 1 },
      [
        [1, 0],
        [2, 0],
      ],
    ],
    ['extrude', { bevel: 0 }, [[3, 0]]],
  );
  it.setFlow(ring);
  it.run([4], 0.2);
  const all = it.list(4);
  // Two lids with n + 2 triangles for n corners in two rings, and two for each side.
  assert.ok(
    all.slice(1).some((n) => n > 40 && n % 4 === 0),
    String(all),
  );
});

test('the lids of what is extruded cover what the shape does, holes left out', async () => {
  const it = await openFake();
  let front = 0;
  let bevel = 0;
  it.scene(
    () => {},
    (_stuff, corners, triangles) => {
      const [at, order] = [
        new Float32Array(it.buffers.get(corners)!.buffer),
        new Uint32Array(it.buffers.get(triangles)!.buffer),
      ];
      for (let i = 0; i < order.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at.subarray(order[i + k] * 8, order[i + k] * 8 + 8));
        const area = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
        if (a[5] > 0.99 && b[5] > 0.99 && c[5] > 0.99) {
          assert.ok(
            bevel > 0 || area > -1e-7,
            `a triangle lies the wrong way around: ${area}, ${[a, b, c].map((p) => p.slice(0, 2).join(' '))}`,
          );
          front += area;
        }
      }
    },
  );
  const area = (...shape: Parameters<typeof flowOf>) => {
    front = 0;
    it.setFlow(flowOf(['render', {}, [[2, 0]]], ['extrude', { bevel, size: 1 }, [[3, 0]]], ...shape));
    it.run([1], 0);
    return front;
  };
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.004, `${a}, not ${b}`);
  const points = 9;
  const star = points * 0.5 * 0.225 * Math.sin(Math.PI / points);
  const hole = Math.PI * 0.05 ** 2;
  near(area(['star', { points, size: 1, inside: 0.45, round: 0 }]), star);
  near(
    area(
      [
        'combine',
        { how: 1 },
        [
          [4, 0],
          [5, 0],
        ],
      ],
      ['star', { points, size: 1, inside: 0.45, round: 0 }],
      ['ellipse', { width: 0.1, height: 0.1 }],
    ),
    star - hole,
  );
  near(
    area(
      [
        'combine',
        { how: 1 },
        [
          [4, 0],
          [5, 0],
        ],
      ],
      ['ellipse', { width: 0.8, height: 0.8 }],
      ['shapeCopies', { count: 5, radius: 0.25 }, [[6, 0]]],
      ['ellipse', { width: 0.1, height: 0.1 }],
    ),
    Math.PI * 0.16 - 5 * hole,
  );
  // Thin triangles may turn over with a round edge, flat on the others. The sum stays right.
  // It makes the lids smaller by its width all around, and holes larger.
  bevel = 0.0075;
  const [out, high] = [0.35, 0.35 * 0.45];
  const long =
    Math.hypot(out * Math.cos(Math.PI / points) - high, out * Math.sin(Math.PI / points)) * 2 * points + Math.PI * 0.2;
  near(
    area(
      [
        'combine',
        { how: 1 },
        [
          [4, 0],
          [5, 0],
        ],
      ],
      ['star', { points, size: 0.7, inside: 0.45, round: 0 }],
      ['ellipse', { width: 0.2, height: 0.2 }],
    ),
    points * out * high * Math.sin(Math.PI / points) - Math.PI * 0.1 ** 2 - bevel * long,
  );
});

test('lights go along with meshes, up to eight of them', async () => {
  const it = await openFake();
  const given: number[][] = [];
  it.scene((numbers) => given.push(numbers));
  const flow = flowOf(
    ['shapes'],
    ['light', { x: 1, y: 2, z: 3, strength: 2, color: [1, 1, 1] }],
    ['moveMesh', { x: 1 }, [[2, 0]]],
    [
      'joinMeshes',
      {},
      [
        [1, 0],
        [3, 0],
      ],
    ],
    ['render', { shadows: 1 }, [[4, 0]]],
  );
  it.setFlow(flow);
  it.run([5], 0);
  const [one] = given;
  assert.equal(one.length, 164);
  assert.equal(one[40], 1);
  assert.deepEqual(one.slice(60, 63), [2, 2, 3]);
  assert.ok(one.slice(44, 60).every(Number.isFinite) && one[59] === 1, String(one.slice(44, 60)));
  given.length = 0;
  it.setFlow(
    flowOf(
      ['scatter', { count: 50 }],
      ['light', {}, [[1, 0]]],
      ['render', { shadows: 1 }, [[2, 0]]],
      ['render', { shadows: 1 }],
    ),
  );
  it.run([3, 4], 0);
  assert.equal(given.length, 2);
  assert.ok(given.some((numbers) => numbers[40] === 8));
  assert.ok(given.every((numbers) => numbers.every(Number.isFinite)));
});

test('a material stays on a mesh that is moved, copied and joined', async () => {
  const it = await openFake();
  const stuffs: number[][] = [];
  it.scene(
    () => {},
    (stuff) => stuffs.push(stuff),
  );
  it.setFlow(
    flowOf(
      ['shapes'],
      ['material', { metal: 1, rough: 0.25 }, [[1, 0]]],
      ['moveMesh', { x: 1 }, [[2, 0]]],
      ['grid', { columns: 2, rows: 2 }],
      [
        'copies',
        {},
        [
          [3, 0],
          [4, 0],
        ],
      ],
      [
        'joinMeshes',
        {},
        [
          [5, 0],
          [1, 0],
        ],
      ],
      ['render', {}, [[6, 0]]],
    ),
  );
  it.run([7], 0);
  assert.deepEqual(
    stuffs.map((it) => [it[4], it[5], it[7]]),
    [
      [0.25, 1, 1],
      [0.5, 0, 0],
    ],
  );
});
