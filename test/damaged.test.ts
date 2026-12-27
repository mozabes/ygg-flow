/** Projects that someone broke by hand, or on purpose: they open without what is wrong, and never stop the engine. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { byId, withInside } from '../src/flow/edits.ts';
import { portsOf, readFlow } from '../src/flow/types.ts';
import { openFake } from './fake.ts';

const project = (...nodes: object[]) => JSON.stringify({ format: 'yggf', version: 1, nodes });

test('what is wrong in a node is left out, and the rest stays', () => {
  const [it] = readFlow(
    project({
      id: 1,
      kind: 'blur',
      x: 'left',
      y: 7,
      settings: { nothing: null, on: true, file: 'a.png' },
      inputs: { 0: { node: 2, output: 0 }, 1: 'x', 2: null },
      clip: 4,
      within: 'x',
      drives: [
        { key: 'amount', part: 0, from: { node: 2, output: 0 }, channel: 0, amount: 1 },
        { key: 'amount' },
        null,
      ],
      keys: { amount: [{ time: 0, value: 1, ease: 'hold' }, 3], other: 'x' },
    }),
  ).nodes;
  assert.deepEqual([it.x, it.y, it.clip, it.within], [0, 7, undefined, undefined]);
  assert.deepEqual(it.inputs, { 0: { node: 2, output: 0 } });
  assert.equal(it.drives.length, 1);
  assert.deepEqual(it.keys, { amount: [{ time: 0, value: 1, ease: 'hold' }], other: [] });
  assert.ok(!('nothing' in it.settings) && it.settings.on === 1 && it.settings.file === 'a.png');
});

test('two nodes never have the same id, and no group is inside itself', () => {
  const { nodes } = readFlow(
    project(
      { id: 1, kind: 'group', within: 2 },
      { id: 2, kind: 'group', within: 1 },
      { id: 2, kind: 'blur' },
      { id: 3, kind: 'blur', within: 3 },
    ),
  );
  assert.deepEqual(
    nodes.map((it) => it.id),
    [1, 2, 3],
  );
  const all = byId({ nodes } as never);
  for (const node of nodes) {
    let steps = 0;
    for (let at = node.within; at !== undefined; at = all.get(at)?.within) assert.ok(++steps < 5);
  }
});

test('every example reads as what it is', () => {
  for (const file of readdirSync('public/examples').filter((it) => it.endsWith('.yggf'))) {
    const text = readFileSync(`public/examples/${file}`, 'utf8');
    const { nodes } = readFlow(text);
    const before = JSON.parse(text).nodes;
    assert.equal(nodes.length, before.length, file);
    nodes.forEach((it, i) => {
      for (const part of ['inputs', 'drives', 'keys', 'clip', 'within', 'shows'] as const)
        if (before[i][part] !== undefined) assert.deepEqual(it[part], before[i][part], `${file}: ${part} of ${it.id}`);
      for (const [key, value] of Object.entries(before[i].settings ?? {}))
        assert.deepEqual(it.settings[key], value, `${file}: ${key} of ${it.id}`);
    });
  }
});

test('examples with a few parts broken still run', async () => {
  // The same ones each time.
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(all: T[]) => all[Math.floor(random() * all.length)];
  const odd: any[] = [null, -1, 1e30, -1e30, 'x', '', [], {}, true, 2 ** 24, 0.5, [1, 2, 3]];
  const files = readdirSync('public/examples')
    .filter((it) => it.endsWith('.yggf'))
    .map((it) => readFileSync(`public/examples/${it}`, 'utf8'));
  for (let i = 0; i < 300; i++) {
    const it = JSON.parse(pick(files));
    const broken: string[] = [];
    for (let k = 0; k < 3; k++) {
      const node = pick<any>(it.nodes);
      const part = pick(['settings', 'within', 'inputs', 'drives', 'keys', 'clip', 'id', 'shows', 'width', 'length']);
      if (part === 'settings') node.settings[pick(Object.keys(node.settings)) ?? 'x'] = pick(odd);
      else if (part === 'id' || part === 'within') node[part] = pick<any>(it.nodes).id;
      else if (part === 'width' || part === 'length') it[part] = pick(odd);
      else node[part] = random() < 0.5 ? pick(odd) : { 0: pick(odd) };
      broken.push(`${node.kind}.${part}`);
    }
    try {
      const flow = readFlow(JSON.stringify(it));
      const engine = await openFake();
      engine.setFlow(flow);
      for (let frame = 0; frame < 2; frame++)
        engine.run(
          flow.nodes.map((n) => n.id),
          frame / 60,
        );
      for (const node of flow.nodes) portsOf(byId(flow), node);
      withInside(
        flow,
        flow.nodes.map((n) => n.id),
      );
    } catch (error) {
      assert.fail(`${i} (${it.name}: ${broken.join(', ')}): ${(error as Error).stack}`);
    }
  }
});
