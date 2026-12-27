import assert from 'node:assert/strict';
import test from 'node:test';
import { readModel } from '../src/engine/model.ts';

test('an OBJ file is read, with any way to name its corners', async () => {
  const v = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\n';
  const square = await readModel(new Blob([`# a square\no it\n${v}f 1 2 3 4\n`]));
  assert.deepEqual([...square.indices], [0, 1, 2, 0, 2, 3]);
  assert.deepEqual([...square.corners.slice(8, 14)], [1, 0, 0, 0, 0, 1], 'it faces us, though the file doesn’t say so');
  const full = await readModel(new Blob([`${v}vt 0.25 0.25\nvn 1 0 0\nf 1/1/1 2/1/1 3//1\r\nf -4/-1 -2 -1\n`]));
  assert.equal(full.indices.length, 6);
  assert.deepEqual([...full.corners.slice(0, 8)], [0, 0, 0, 1, 0, 0, 0.25, 0.75]);
  await assert.rejects(readModel(new Blob(['v 0 0 0\n'])), /no triangles/);
  await assert.rejects(readModel(new Blob(['v 0 0 0\nf 1 2 3\n'])), /without a place/);
});
