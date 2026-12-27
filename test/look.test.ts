import assert from 'node:assert/strict';
import test from 'node:test';
import { flowOf, openFake } from './fake.ts';

test('Movement says how much moves and where, and stays there when nothing does', async () => {
  const it = await openFake();
  it.setFlow(flowOf(['noise'], ['movement', { smooth: 0 }, [[1, 0]]]));
  const see = (places: number[]) => {
    const all = new Uint8Array(64 * 36 * 4);
    for (const i of places) all[i * 4 + 3] = 255;
    it.program.room(it.app, all.length);
    it.give(all);
    it.program.take_pixels(it.app, 2, 64, 36);
  };
  it.run([2], 0);
  assert.deepEqual(it.values(2, 1), [0, 0, 0]);
  // The right half.
  see(Array.from({ length: 64 * 36 }, (_, i) => i).filter((i) => i % 64 >= 32));
  it.run([2], 0.1);
  const [amount, across, up] = it.values(2, 1);
  assert.ok(
    Math.abs(amount - 0.5) < 0.01 && Math.abs(across - 0.5) < 0.01 && Math.abs(up) < 0.01,
    `${amount} ${across} ${up}`,
  );
  see([]);
  it.run([2], 0.2);
  assert.deepEqual(it.values(2, 1), [0, across, up]);
});

test('Hands and Body give named channels, and joints that lie on the image', async () => {
  const it = await openFake(() => ({ rate: 0, channels: [[0.5], [0.2], [1], [0], [1]], events: [0, 0, 0, 1, 1, 0.1] }));
  it.setFlow(flowOf(['noise'], ['hands', { count: 0, width: 3.2 }, [[1, 0]]]));
  it.run([2], 0);
  assert.deepEqual(
    it
      .names(2)
      // oxlint-disable-next-line no-control-regex -- the engine puts these between names
      .split(/[\x1e\x1f\n]/)
      .slice(0, 5),
    ['across', 'up', 'open', 'pinch', 'seen'],
  );
  assert.ok(Math.abs(it.values(2)[1] - 0.2) < 1e-6);
  const [, count] = it.list(2, 1);
  assert.equal(count, 2, String(it.list(2, 1).slice(0, 12)));
});

test('Cut out people waits for its mask, and keeps the picture that it belongs to', async () => {
  let counts = [0, 0];
  const it = await openFake(() => ({ rate: 0, channels: counts.map((n) => [n]) }));
  it.setFlow(flowOf(['noise'], ['people', {}, [[1, 0]]]));
  const copies = (now: number[]) => {
    counts = now;
    const before = it.calls.get('gpu_copy') ?? 0;
    it.run([2], 0);
    return (it.calls.get('gpu_copy') ?? 0) - before;
  };
  assert.deepEqual([copies([0, 0]), copies([1, 0]), copies([1, 0]), copies([2, 1]), copies([2, 2])], [0, 1, 0, 2, 1]);
});
