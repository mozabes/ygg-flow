import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeOf, changed } from '../src/flow/change.ts';
import * as edits from '../src/flow/edits.ts';
import { emptyFlow, type Flow } from '../src/flow/types.ts';

const twoNodes = () => {
  const [one] = edits.add(emptyFlow('It'), 'noise', 0, 0);
  const [flow] = edits.add(one, 'screen', 300, 0);
  return {
    ...flow,
    files: { 'a.png': { type: 'image/png', data: 'AAAA' }, 'b.png': { type: 'image/png', data: 'BBBB' } },
  };
};
/** What the other side has after it, as it only gets a copy. */
const sent = (before: Flow | null, flow: Flow, isOther = false) =>
  changed(before && structuredClone(before), structuredClone(changeOf(before, flow, isOther)));

test('an edit is sent as the nodes that it changes, without the files', () => {
  const before = twoNodes();
  const after = edits.set(before, 1, 'scale', 3);
  const change = changeOf(before, after, false);
  assert.deepEqual([change.nodes.map((it) => it.id), change.files], [[1], {}]);
  assert.deepEqual(sent(before, after), after);
});
test('nodes and files that go, come, and change places', () => {
  const before = twoNodes();
  const [added] = edits.add(before, 'blur', 0, 0);
  const after = {
    ...added,
    name: 'Other',
    nodes: [added.nodes[2], added.nodes[1]],
    files: { 'b.png': before.files['b.png'], 'c.png': { type: 'image/png', data: 'CCCC' } },
  };
  assert.deepEqual(Object.keys(changeOf(before, after, false).files), ['a.png', 'c.png']);
  assert.deepEqual(sent(before, after), after);
});
test('another project is sent whole, and keeps nothing of the one before', () => {
  const flow = twoNodes();
  const change = changeOf(flow, flow, true);
  assert.deepEqual([change.nodes.length, Object.keys(change.files).length], [2, 2]);
  assert.deepEqual(changed(edits.add(emptyFlow('Before'), 'blur', 0, 0)[0], change), flow);
  assert.deepEqual(sent(null, flow, true), flow);
});
