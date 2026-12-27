import assert from 'node:assert/strict';
import test from 'node:test';
import * as edits from '../src/flow/edits.ts';
import { flowOf, openFake } from './fake.ts';

/** Films a node, and gives the corners of its first mesh: 8 numbers each. */
async function filmed(...nodes: Parameters<typeof flowOf>) {
  const it = await openFake();
  let corners: Float32Array<ArrayBufferLike> = new Float32Array();
  let stuff: number[] = [];
  it.scene(
    () => {},
    (look, at) => {
      stuff = look;
      corners = new Float32Array(it.buffers.get(at)!.buffer);
    },
  );
  const flow = flowOf(...nodes);
  return {
    it,
    flow,
    film: (to = flow, time = 0) => {
      it.setFlow(to);
      it.run([1], time);
      return { corners, stuff };
    },
  };
}
const at = (corners: Float32Array, i: number) => [...corners.subarray(i * 8, i * 8 + 3)];
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((x, k) => x - b[k]));

test('a route has you in its middle, leads away from you, and its points are as far apart as was asked', async () => {
  const { flow, film } = await filmed(
    ['render', {}, [[2, 0]]],
    [
      'sweep',
      { corners: 2, size: 1 },
      [
        [3, 0],
        [4, 0],
      ],
    ],
    ['path', { path: 'M0 0 L1 0', size: 0.001 }],
    ['route', { ahead: 20, behind: 3, gap: 0.5, bends: 60, smooth: 0 }, [[5, 0]]],
    ['slider', { value: 7.3 }],
  );
  for (const far of [0, 7.3, 512.9]) {
    const { corners } = film(edits.set(flow, 5, 'value', far));
    const all = Array.from({ length: corners.length / 24 }, (_, i) => at(corners, i * 3 + 1));
    for (let i = 1; i < all.length; i++)
      assert.ok(Math.abs(apart(all[i], all[i - 1]) - 0.5) < 0.004, `${far}: ${i} is ${apart(all[i], all[i - 1])}`);
    const near = Math.min(...all.map((p) => Math.hypot(...p)));
    assert.ok(near <= 0.26, `the nearest is ${near} away`);
    assert.ok(all.at(-1)![2] < -5 && all[0][2] > 1, `${all[0]} to ${all.at(-1)}`);
  }
});

test('the bumps of a sweep stay at their places while a route goes by', async () => {
  const { flow, film } = await filmed(
    ['render', {}, [[2, 0]]],
    [
      'sweep',
      { corners: 12, size: 4, uneven: 0.5, scale: 1 },
      [
        [3, 0],
        [4, 0],
      ],
      { drives: [{ key: 'slide', part: 0, from: { node: 4, output: 1 }, channel: 0, amount: 1 }] },
    ],
    ['path', { path: 'M0 0 L0 1 L1 1 L1 0', size: 1 }],
    ['route', { ahead: 10, behind: 2, gap: 0.5, bends: 0, hills: 0, smooth: 4 }, [[5, 0]]],
    ['slider', { value: 3 }],
  );
  const first = film().corners.slice();
  const next = film(edits.set(flow, 5, 'value', 3.5), 0.1).corners;
  // Half a unit further is one ring further.
  for (let i = 0; i < 13 * 20; i++) {
    const a = at(first, i + 13);
    const b = at(next, i);
    assert.ok(apart([a[0], a[1], a[2] + 0.5], b) < 0.003, `${i}: ${a}, ${b}`);
  }
});

test('Relief is kept by Material, in either order', async () => {
  const one = await filmed(
    ['render', {}, [[2, 0]]],
    ['material', {}, [[3, 0]]],
    [
      'relief',
      { amount: 0.25 },
      [
        [4, 0],
        [5, 0],
      ],
    ],
    ['shapes'],
    ['gradient'],
  );
  const other = await filmed(
    ['render', {}, [[3, 0]]],
    ['material', {}, [[4, 0]]],
    [
      'relief',
      { amount: 0.25 },
      [
        [2, 0],
        [5, 0],
      ],
    ],
    ['shapes'],
    ['gradient'],
  );
  for (const it of [one, other]) assert.deepEqual(it.film().stuff.slice(7, 9), [1, 0.25]);
});

test('what Trails left drifts away', async () => {
  const it = await openFake();
  const dots: Float32Array[] = [];
  it.setFlow(
    flowOf(
      ['render', {}, [[2, 0]]],
      ['tube', {}, [[3, 0]]],
      ['trails', { length: 10, every: 1, z: 6 }, [[4, 0]]],
      ['grid', { columns: 1, rows: 1 }],
    ),
  );
  it.scene(
    () => {},
    (_look, corners) => dots.push(new Float32Array(it.buffers.get(corners)!.buffer)),
  );
  for (let i = 0; i < 12; i++) it.run([1], i / 60);
  const z = Array.from(dots.at(-1)!).filter((_, i) => i % 8 === 2);
  assert.ok(Math.abs(Math.max(...z) - Math.min(...z) - 1) < 0.01, `${Math.min(...z)} to ${Math.max(...z)}`);
});

test('with a smooth flight, the way turns far less from one moment to the next', async () => {
  const it = await openFake();
  const shakes = (smooth: number) => {
    const all: number[] = [];
    for (let i = 0; i < 300; i++) {
      it.setFlow(flowOf(['route', { smooth, bends: 45, length: 12 }, [[2, 0]]], ['slider', { value: 20 + i * 0.7 }]));
      it.run([1], i / 60);
      all.push(it.values(1, 1)[1]);
    }
    const speed = all.slice(1).map((v, i) => v - all[i]);
    return Math.max(...speed.slice(1).map((v, i) => Math.abs(v - speed[i])));
  };
  assert.ok(shakes(24) < shakes(0) / 4, `${shakes(24)}, ${shakes(0)}`);
});

test('a Render as a mirror sees it turns the scene over at the mirror', async () => {
  const it = await openFake();
  let view: number[] = [];
  it.scene((numbers) => {
    view = numbers;
  });
  const seen = (mirrored: number, [x, y, z]: number[]) => {
    it.setFlow(flowOf(['render', { mirrored, mirrorAt: -1.5, around: 20, above: 25 }, [[2, 0]]], ['shapes']));
    it.run([1], 0);
    const c = [0, 1, 2, 3].map((k) => view[k] * x + view[4 + k] * y + view[8 + k] * z + view[12 + k]);
    return [c[0] / c[3], c[1] / c[3]];
  };
  const [a, b] = [seen(1, [0.4, 0.3, -1]), seen(0, [0.4, -3.3, -1])];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4, `${a}, ${b}`);
});

test('a formula sets the place and the size of each point, or changes those that come in', async () => {
  const { film } = await filmed(
    ['render', {}, [[2, 0]]],
    [
      'sweep',
      { corners: 2, size: 1 },
      [
        [3, 0],
        [4, 0],
      ],
    ],
    ['path', { path: 'M0 0 L1 0', size: 0.001 }],
    ['formulaPoints', { code: 'y = y + 1\nz = z * 2' }, [[5, 0]]],
    ['formulaPoints', { count: 5, code: 'z = -i * 4\nx = n * 0.1' }],
  );
  const { corners } = film();
  for (let n = 0; n < 5; n++)
    assert.ok(apart(at(corners, n * 3 + 1), [n * 0.1, 1, -n * 2]) < 0.01, `${at(corners, n * 3 + 1)}`);
});

test('things along a route stay at their places on it, and far points are wider apart', async () => {
  const it = await openFake();
  const places = (far: number, more: Record<string, number>) => {
    let all: number[] = [];
    it.setFlow(
      flowOf(
        ['render', {}, [[2, 0]]],
        ['tube', { sides: 3, width: 0.001 }, [[3, 0]]],
        ['route', { ahead: 60, behind: 0, gap: 0.5, bends: 0, hills: 0, smooth: 0, ...more }, [[4, 0]]],
        ['slider', { value: far }],
      ),
    );
    it.scene(
      () => {},
      (_look, at) => {
        const c = new Float32Array(it.buffers.get(at)!.buffer);
        all = Array.from(
          { length: c.length / 32 },
          (_, i) => -(c[i * 32 + 2] + c[i * 32 + 10] + c[i * 32 + 18]) / 3 + far,
        );
      },
    );
    it.run([1], 0);
    return all;
  };
  for (const far of [0.2, 3.7, 41])
    for (const z of places(far, { every: 20 })) assert.ok(Math.abs(z / 10 - Math.round(z / 10)) < 0.01, `${far}: ${z}`);
  const coarse = places(0, { coarse: 20 });
  const gaps = coarse.slice(1).map((z, i) => z - coarse[i]);
  assert.ok(Math.abs(gaps[0] - 0.5) < 0.01 && Math.abs(gaps.at(-1)! - 2) < 0.01, `${gaps}`);
});
