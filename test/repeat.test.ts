import assert from 'node:assert/strict';
import test from 'node:test';
import * as edits from '../src/flow/edits.ts';
import { spread } from '../src/flow/repeat.ts';
import { readShape } from '../src/flow/shape.ts';
import { forEngine, readFlow, type Drive, type Flow, type FlowNode, type SettingValue } from '../src/flow/types.ts';
import { flowOf, openFake } from './fake.ts';

/** A flow with these nodes of it in a Repeat, whose id is given too. */
function repeated(flow: Flow, inside: number[], settings: Record<string, SettingValue>): [Flow, number] {
  const [next, id] = edits.group(flow, new Set(inside), 'Group');
  return [
    Object.entries(settings).reduce(
      (it, [key, value]) => edits.set(it, id, key, value),
      edits.setRepeats(next, id, true),
    ),
    id,
  ];
}
const driven = (key: string, node: number, channel: number, amount: number, output = 0): Partial<FlowNode> => ({
  drives: [{ key, part: 0, from: { node, output }, channel, amount } as Drive],
});
const near = (a: number[], b: number[], by = 0.001) =>
  assert.ok(a.length === b.length && a.every((it, i) => Math.abs(it - b[i]) < by), `${a} isn’t ${b}`);

test('a flow without a Repeat stays the same object', () => {
  const flow = flowOf(['star']);
  assert.equal(spread(flow, new Map()).flow, flow);
});

test('Which copy is another number in each copy, and signals go side by side, or are added', async () => {
  const it = await openFake();
  for (const [signals, wanted] of [
    [0, [0, 0.5, 1]],
    [1, [1.5]],
    [2, [0.5]],
  ] as const) {
    const [flow, id] = repeated(
      flowOf(['whichCopy'], ['channels', { count: 1 }, [[1, 0]]], ['math', { does: 0, b: 0 }, [[2, 0]]]),
      [1, 2],
      { count: 3, signals },
    );
    it.setFlow(flow);
    it.run([3, it.outside(2, id)], 0);
    near(it.values(3), [...wanted]);
    near(it.values(it.outside(2, id)), [...wanted]);
    // Inside, it is the first copy.
    near(it.values(it.outside(2, 1)), [0]);
  }
  const [flow, id] = repeated(flowOf(['whichCopy']), [1], { count: 4 });
  it.setFlow(flow);
  it.run([it.outside(1, id)], 0);
  const all = it.values(it.outside(1, id));
  near(
    [5, 10, 15].map((i) => all[i + 2]),
    [0.25, 0.5, 0.75],
  );
  near(
    [0, 5, 10, 15].map((i) => all[i + 3]),
    [1, 2, 3, 4],
  );
  near(
    [0, 5, 10, 15].map((i) => all[i + 1]),
    [-1, -1 / 3, 1 / 3, 1],
  );
  assert.equal(new Set([4, 9, 14, 19].map((i) => all[i])).size, 4);
  // Outside of a Repeat it is the only one.
  it.setFlow(flowOf(['whichCopy']));
  it.run([1], 0);
  near(it.values(1).slice(0, 4), [0.5, 0, 0, 1]);
});

test('only what differs is made more than once', () => {
  const flow = flowOf(
    ['noise'],
    ['whichCopy'],
    ['transform', {}, [[1, 0]], driven('x', 2, 1, 1)],
    ['blur', {}, [[3, 0]]],
  );
  const [made] = repeated(flow, [1, 2, 3], { count: 5 });
  const out = spread(made, new Map()).flow.nodes;
  assert.deepEqual(
    ['noise', 'whichCopy', 'transform', 'blur', 'repeat'].map((kind) => out.filter((it) => it.kind === kind).length),
    [1, 5, 5, 1, 1],
  );
  // Without anything that differs, there is still one of each, but it lies on itself.
  const [same] = repeated(flowOf(['noise'], ['blur', {}, [[1, 0]]]), [1], { count: 5 });
  const plain = spread(same, new Map()).flow.nodes;
  assert.equal(plain.length, 3);
  assert.equal(Object.keys(plain.find((it) => it.kind === 'repeat')!.inputs).length, 5);
});

test('copies keep their ids through changes, so what they remember stays', async () => {
  const it = await openFake();
  const [flow, id] = repeated(
    flowOf(['whichCopy'], ['accumulate', {}, [[1, 0]]], ['channels', { first: 4 }, [[2, 0]]]),
    [1, 2, 3],
    { count: 3 },
  );
  it.setFlow(flow);
  for (let i = 0; i < 60; i++) it.run([it.outside(3, id)], i / 60);
  const before = it.values(it.outside(3, id));
  near(before, [1, 2, 3], 0.1);
  it.setFlow(edits.set(edits.move(flow, new Set([2]), 5, 5), id, 'count', 4));
  it.run([it.outside(3, id)], 1);
  near(it.values(it.outside(3, id)).slice(0, 3), [1, 2, 3], 0.2);
});

test('later copies are behind on keys, clips and time', async () => {
  const it = await openFake();
  const keys = {
    value: [
      { time: 0, value: 0, ease: 'straight' },
      { time: 1, value: 1, ease: 'straight' },
    ],
  } as FlowNode['keys'];
  const [flow, id] = repeated(flowOf(['slider', {}, [], { keys }]), [1], { count: 3, later: 0.25 });
  it.setFlow(flow);
  it.run([it.outside(1, id)], 0.6);
  near(it.values(it.outside(1, id)), [0.6, 0.35, 0.1]);
  const [timed, two] = repeated(
    flowOf(['formula', { code: 'x = t' }], ['slider', { value: 1 }, [], { clip: [0.2, 0.5] }]),
    [1, 2],
    { count: 2, later: -0.25 },
  );
  it.setFlow(timed);
  it.run([it.outside(1, two), it.outside(2, two)], 0.1);
  near(it.values(it.outside(1, two)), [0.1, 0.35]);
  // The first copy's clip hasn't started, and the second one's has.
  near(it.values(it.outside(2, two)), [1]);
});

test('a Repeat in a Repeat, and in a group', async () => {
  const it = await openFake();
  // Inside: 3 copies of its own number, plus 10 times the number of the outer one.
  const base = flowOf(
    ['whichCopy'],
    ['whichCopy'],
    [
      'math',
      { does: 0, b: 0 },
      [[2, 0]],
      { drives: [{ key: 'add', part: 0, from: { node: 1, output: 0 }, channel: 3, amount: 10 }] },
    ],
    ['channels', { first: 4 }, [[3, 0]]],
    ['math', { does: 0, b: 0 }, [[4, 0]]],
  );
  const [first, inner] = repeated(base, [2, 3, 4], { count: 3 });
  const [flow, outer] = repeated(first, [1, inner], { count: 2 });
  it.setFlow(flow);
  it.run([5, it.outside(4, inner), it.outside(4, outer)], 0);
  near(it.values(5), [11, 12, 13, 21, 22, 23]);
  near(it.values(it.outside(4, inner)), [11, 12, 13]);
  near(it.values(it.outside(4, outer)), [11, 12, 13, 21, 22, 23]);
  // Also when nothing outside needs it.
  const alone = edits.remove(flow, [5]);
  it.setFlow(alone);
  it.run([it.outside(4, outer)], 0);
  assert.equal(it.values(it.outside(4, outer)).length, 6);
  const [grouped, group] = edits.group(flow, new Set([outer]), 'Group');
  it.setFlow(grouped);
  it.run([5, it.outside(4, group)], 0);
  near(it.values(5), [11, 12, 13, 21, 22, 23]);
  assert.equal(it.values(it.outside(4, group)).length, 6);
});

test('every type of result comes together, and nothing is left on the GPU', async () => {
  const it = await openFake();
  const cases: [string, string, (list: number[]) => void][] = [
    ['gradient', 'turn', (l) => assert.equal(l[0], 3)],
    ['grid', 'raise', (l) => assert.deepEqual([l[0], l[1] % 4], [4, 0])],
    ['shapes', 'size', (l) => assert.equal(l[0], 5)],
    ['star', 'x', (l) => assert.deepEqual([l[0], l[1]], [7, 4])],
    ['table', 'rows', (l) => assert.equal(l[0], 6)],
  ];
  for (const [kind, key, check] of cases) {
    const own = kind === 'table' ? {} : driven(key, 1, 0, 0.5);
    const [flow, id] = repeated(flowOf(['whichCopy'], [kind, {}, [], own]), [1, 2], { count: 4 });
    it.setFlow(flow);
    for (let i = 0; i < 3; i++) it.run([it.outside(2, id)], i / 60);
    check(it.list(it.outside(2, id)));
  }
  const [flow, id] = repeated(flowOf(['time']), [1], { count: 3 });
  it.setFlow({
    ...flow,
    nodes: flow.nodes.map((n) =>
      n.id === id ? { ...n, shows: { inputs: [], settings: [], outputs: [{ node: 1, output: 1 }] } } : n,
    ),
  });
  it.run([it.outside(1, id, 1)], 0);
  assert.deepEqual(it.list(it.outside(1, id, 1)).slice(0, 2), [2, 3]);
  it.setFlow(flowOf());
  assert.equal(it.live.size, 0);
});

test('shapes lie on each other in order, with the blend', async () => {
  const it = await openFake();
  const [flow, id] = repeated(flowOf(['whichCopy'], ['star', {}, [], driven('x', 1, 1, 0.5)]), [1, 2], {
    count: 3,
    blend: 3,
  });
  it.setFlow(flow);
  it.run([it.outside(2, id)], 0);
  it.program.small_view(it.app, it.outside(2, id), 0, 0, 1);
  const made = readShape(it.shapes.get(it.outside(2, id))!);
  assert.ok('layers' in made);
  assert.deepEqual(
    made.layers.map((l) => l.blend),
    [0, 1, 1],
  );
});

test('a Repeat is made from a group and back, saved, copied, and starts with something in it', () => {
  const [flow, id] = repeated(flowOf(['star']), [1], { count: 9 });
  assert.equal(readFlow(JSON.stringify(flow)).nodes.find((it) => it.id === id)!.settings.count, 9);
  const back = edits.setRepeats(flow, id, false);
  assert.equal(back.nodes.find((it) => it.id === id)!.kind, 'group');
  assert.equal(forEngine(spread(back, new Map()).flow), forEngine(flowOf(['star'])));
  assert.deepEqual(
    edits.ungroup(flow, id).nodes.map((it) => [it.kind, it.within]),
    [['star', undefined]],
  );
  const inside = edits.withInside(flow, [id]);
  const [twice] = edits.paste(
    flow,
    flow.nodes.filter((it) => inside.has(it.id)),
    10,
    10,
    undefined,
    true,
  );
  assert.equal(spread(twice, new Map()).flow.nodes.filter((it) => it.kind === 'repeat').length, 2);
  const [starter, made] = edits.addRepeat(flowOf(), 40, 50);
  const out = spread(starter, new Map());
  assert.equal(out.flow.nodes.filter((it) => it.kind === 'star').length, 6);
  assert.notEqual(out.outputOf({ node: 2, output: 0 }, made).node, 2);
});
