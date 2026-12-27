import assert from 'node:assert/strict';
import test from 'node:test';
import * as edits from '../src/flow/edits.ts';
import { flowOf, openFake } from './fake.ts';

const looks = (count: number) =>
  Array.from({ length: count }, (_, i) => ['flat', { size: 0.1 * (i + 1) }] as [string, Record<string, number>]);
/** Which scene comes, and how far it is. */
const state = (it: Awaited<ReturnType<typeof openFake>>, node: number) => [
  it.program.recall(it.app, node, 0),
  it.program.recall(it.app, node, 1),
  it.program.recall(it.app, node, 2),
];

test('Scenes: the setting, an event, a signal and the page each choose one, and a change takes its time', async () => {
  let pick = 0;
  const it = await openFake((node) => {
    if (node !== 6) return null;
    const now = pick;
    pick = 0;
    return { rate: 0, channels: [[now]] };
  });
  const flow = flowOf(
    ...looks(3),
    ['time', { tempo: 60 }],
    ['slider', { value: 1 }],
    ['scenes', { seconds: 0.5 }, [[1, 0], [2, 0], [3, 0], null, null, null, null, null, [4, 1], [5, 0]]],
  );
  const quiet = edits.disconnect(flow, 6, 8);
  it.setFlow(quiet);
  let time = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) it.run([6], (time += 1 / 60));
  };
  run(0.2);
  assert.deepEqual(state(it, 6), [0, 0, 1]);
  it.setFlow(edits.set(quiet, 6, 'scene', 2));
  run(0.25);
  const [from, to, share] = state(it, 6);
  assert.deepEqual([from, to], [0, 1]);
  assert.ok(share > 0.3 && share < 0.6, String(share));
  // A change that is cut short starts from what is seen.
  pick = 3;
  run(1 / 60);
  assert.deepEqual(state(it, 6), [-1, 2, 0]);
  run(0.6);
  assert.deepEqual(state(it, 6), [2, 2, 1]);
  // Nothing is wired to the fifth.
  pick = 5;
  run(0.1);
  assert.equal(state(it, 6)[1], 2);
  it.setFlow(edits.set(edits.set(quiet, 6, 'scene', 2), 5, 'value', 1));
  it.setFlow(edits.set(edits.set(quiet, 6, 'scene', 2), 5, 'value', 2));
  run(1);
  assert.equal(state(it, 6)[1], 1);
  // One beat a second, so three of them go around.
  it.program.restart(it.app);
  it.setFlow(flow);
  time = 0.5;
  const seen: number[] = [];
  for (let i = 0; i < 4; i++) {
    run(1);
    seen.push(state(it, 6)[1]);
  }
  assert.deepEqual(
    seen.map((s, i) => (s - seen[0] + 3) % 3 === i % 3),
    [true, true, true, true],
  );
});

test('Scenes that nobody sees don’t run', async () => {
  const it = await openFake();
  const flow = flowOf(
    ['noise'],
    ['noise'],
    ['blur', {}, [[1, 0]]],
    ['blur', {}, [[2, 0]]],
    [
      'scenes',
      {},
      [
        [3, 0],
        [4, 0],
      ],
    ],
  );
  it.setFlow(flow);
  for (let i = 0; i < 10; i++) it.run([5], i / 60);
  const cost = (nodes: number[]) => {
    const before = it.calls.get('gpu_filter') ?? 0;
    it.run(nodes, 1);
    return (it.calls.get('gpu_filter') ?? 0) - before;
  };
  const one = cost([5]);
  assert.equal(cost([5, 4]), one * 2);
  it.setFlow(edits.set(flow, 5, 'scene', 2));
  it.run([5], 1);
  // Both during the change, and the change itself.
  assert.equal(cost([5]), one * 2 + 1);
});

test('Frame memory keeps as many frames as it should, goes on hold, and fits into a texture', async () => {
  const it = await openFake();
  const flow = flowOf(['noise'], ['slider', { value: 0 }], ['frames', { seconds: 1, rate: 1 }, [[1, 0], null, [2, 0]]]);
  const kept = () => it.calls.get('gpu_part') ?? 0;
  it.setFlow(flow);
  for (let i = 0; i < 60; i++) it.run([3], i / 60);
  assert.ok(Math.abs(kept() - 15) <= 1, `${kept()} frames`);
  const before = kept();
  it.setFlow(edits.set(flow, 2, 'value', 1));
  for (let i = 0; i < 60; i++) it.run([3], 1 + i / 60);
  assert.equal(kept(), before);
  // Without time, nothing is kept.
  it.setFlow(flow);
  for (let i = 0; i < 9; i++) it.run([3], 2, 0);
  assert.equal(kept(), before);
  // The most that it can be asked to keep.
  it.setFlow({
    ...edits.set(edits.set(edits.set(flow, 3, 'seconds', 10), 3, 'rate', 3), 3, 'size', 0),
    width: 7680,
    height: 4320,
  });
  for (let i = 0; i < 5; i++) it.run([3], 3 + i / 60);
  it.setFlow(flowOf());
  assert.equal(it.live.size, 0);
});
