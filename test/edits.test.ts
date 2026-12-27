import assert from 'node:assert/strict';
import test from 'node:test';
import * as edits from '../src/flow/edits.ts';
import { Store, newDrag } from '../src/flow/store.ts';
import { canConnect, emptyFlow, forEngine, outputType, portsOf, readFlow } from '../src/flow/types.ts';
import { flowOf } from './fake.ts';

test('wires only join the same types, and only Feedback closes a circle', () => {
  const flow = flowOf(
    ['wave'],
    ['gradient'],
    ['blur', {}, [[4, 0]]],
    ['feedback', {}, []],
    ['switch', {}, [[2, 0]]],
    ['math'],
  );
  const nodes = edits.byId(flow);
  const can = (from: number, to: number, input = 0) => canConnect(nodes, { node: from, output: 0 }, to, input);
  assert.ok(!can(1, 3));
  assert.ok(can(2, 3));
  assert.ok(can(3, 4));
  assert.ok(!can(3, 3));
  assert.equal(outputType(nodes, { node: 5, output: 0 }), 'image');
  assert.ok(can(5, 3) && !can(5, 6));
});

test('the settings with keys stay in their order when a key is moved', () => {
  let flow = flowOf(['gradient']);
  const id = flow.nodes[0].id;
  const at = (time: number) => ({ time, value: 1, ease: 'smooth' as const });
  for (const key of ['x', 'y', 'z']) flow = edits.setKey(flow, id, key, at(0));
  flow = edits.setKeys(flow, id, 'x', [at(2)]);
  assert.deepEqual(Object.keys(flow.nodes[0].keys), ['x', 'y', 'z']);
  assert.equal(flow.nodes[0].keys.x[0].time, 2);
  assert.deepEqual(Object.keys(edits.setKeys(flow, id, 'y', []).nodes[0].keys), ['x', 'z']);
});

test('a group shows its loose ends, and folding it out gives the same graph', () => {
  const flow = flowOf(['gradient'], ['blur', {}, [[1, 0]]], ['color', {}, [[2, 0]]], ['screen', {}, [[3, 0]]]);
  const [grouped, id] = edits.group(flow, new Set([2, 3]), 'Look');
  const { inputs, outputs } = portsOf(edits.byId(grouped), edits.byId(grouped).get(id)!);
  assert.deepEqual(
    inputs.map((it) => [it.node, it.index]),
    [[2, 0]],
  );
  assert.deepEqual(
    outputs.map((it) => [it.node, it.index]),
    [[3, 0]],
  );
  assert.equal(forEngine(grouped), forEngine(flow));
  assert.deepEqual(
    edits.ungroup(grouped, id).nodes.map((it) => it.id),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    edits.remove(grouped, [id]).nodes.map((it) => it.id),
    [1, 4],
  );
  const [pasted, copies] = edits.paste(
    grouped,
    grouped.nodes.filter((it) => edits.withInside(grouped, [id]).has(it.id)),
    20,
    20,
    undefined,
    false,
  );
  assert.equal(copies.size, 1);
  assert.equal(pasted.nodes.length, 8);
  const copy = pasted.nodes.find((it) => copies.has(it.id))!;
  assert.ok(copy.shows!.inputs.every((it) => it.node > 5));
});

test('Blend shows Above over Below, and its wires stay what they were', () => {
  const flow = flowOf(
    ['gradient'],
    ['noise'],
    [
      'blend',
      {},
      [
        [1, 0],
        [2, 0],
      ],
    ],
  );
  const nodes = edits.byId(flow);
  assert.deepEqual(
    portsOf(nodes, nodes.get(3)!).inputs.map((it) => [it.port.name, it.index]),
    [
      ['Above', 1],
      ['Below', 0],
    ],
  );
  const tidy = edits.byId(edits.tidy(flow, undefined, () => 200));
  assert.ok(tidy.get(2)!.y < tidy.get(1)!.y);
});

test('taking a node out joins its neighbours', () => {
  const flow = flowOf(['gradient'], ['blur', {}, [[1, 0]]], ['screen', {}, [[2, 0]]]);
  assert.deepEqual(edits.byId(edits.removeAndJoin(flow, new Set([2]))).get(3)!.inputs, { 0: { node: 1, output: 0 } });
});

test('undo, and a slider as one step', () => {
  const store = new Store();
  store.open(flowOf(['wave']));
  for (let i = 0; i < 9; i++) store.edit((it) => edits.set(it, 1, 'speed', i), 'speed');
  store.edit((it) => edits.set(it, 1, 'low', 5));
  store.undo();
  assert.equal(store.node(1)!.settings.speed, 8);
  store.undo();
  assert.equal(store.node(1)!.settings.speed, 0.25);
  assert.ok(!store.canUndo);
  store.redo();
  assert.equal(store.node(1)!.settings.speed, 8);
});

test('a project is the same after saving it, and other files are refused', () => {
  const flow = flowOf(['text', { text: 'a \\ b\nc' }]);
  assert.deepEqual(readFlow(JSON.stringify(flow)), flow);
  assert.match(forEngine(flow), /words 0 a \\\\ b\\nc/);
  assert.throws(() => readFlow('{"nodes":[]}'), /isn’t a ygg-flow project/);
  assert.equal(
    readFlow(
      JSON.stringify({
        ...flow,
        nodes: [
          { id: 1, kind: 'nonsense' },
          { id: 2, kind: 'wave' },
        ],
      }),
    ).nodes.length,
    1,
  );
});

test('a group shows what it makes, and has no picture without an output', () => {
  let [flow, wave] = edits.add(emptyFlow(), 'wave', 0, 0);
  const [grouped, id] = edits.group(flow, new Set([wave]), 'Group');
  const node = edits.byId(grouped).get(id)!;
  assert.equal(edits.previewOf(node), edits.PREVIEW);
  assert.equal(edits.previewOf(edits.byId(edits.toggleShown(grouped, id, 'outputs', wave, 0)).get(id)!), 0);
});

test('a drag is one step of undo, however long it takes, and the next drag is another', () => {
  const store = new Store();
  const real = performance.now;
  let now = 0;
  performance.now = () => now;
  try {
    store.edit((it) => edits.add(it, 'wave', 0, 0)[0]);
    const [one, two] = [newDrag(), newDrag()];
    const x = () => store.flow.nodes[0].x;
    const move = (merge: number) => {
      now += 5000;
      store.edit((it) => edits.move(it, new Set([1]), 10, 0), merge);
    };
    move(one);
    move(one);
    move(two);
    assert.equal(x(), 30);
    store.undo();
    assert.equal(x(), 20);
    store.undo();
    assert.equal(x(), 0);
  } finally {
    performance.now = real;
  }
});
