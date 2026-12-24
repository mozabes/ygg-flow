import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShapeItem, deserialize, type GroupShapeT, type LayerT, type ShapeLayerT, type StaticPathT, type PathShapeT } from 'ygg-animation';
import * as edits from '../src/flow/edits.ts';
import { animationOf, fileOf, readShape } from '../src/flow/shape.ts';
import { canConnect, emptyFlow, type SettingValue } from '../src/flow/types.ts';
import { openFake } from './fake.ts';

/** Each node with its settings and wires, by its place in the list from 1. Its last shape comes back. */
async function shapeOf(...nodes: [string, Record<string, SettingValue>?, (number | null)[]?][]) {
  let flow = emptyFlow();
  for (const [kind, settings = {}, inputs = []] of nodes) {
    const [next, id] = edits.add(flow, kind, 0, 0);
    flow = Object.entries(settings).reduce((it, [key, value]) => edits.set(it, id, key, value), next);
    inputs.forEach((from, i) => { if (from) flow = edits.connect(flow, { node: from, output: 0 }, id, i); });
  }
  const it = await openFake();
  it.setFlow(flow);
  it.run([nodes.length], 0);
  it.program.small_view(it.app, nodes.length, 0, 0, 1);
  return { it, shape: it.shapes.get(nodes.length)! };
}
const single = (numbers: number[]) => { const it = readShape(numbers); assert.ok('source' in it); return it; };
const itemsOf = (layer: LayerT) => ((layer.content as ShapeLayerT).shapes[0].item as GroupShapeT).shapes.map((it) => (it.item as GroupShapeT).shapes.map((s) => ShapeItem[s.itemType]));
/** The lines of a path: closed or not, and each corner's place, in a picture that is 100 high. */
async function linesOf(path: string) {
  const { shape } = await shapeOf(['path', { path, size: 1 }]);
  if (!shape) return null;
  const layer = animationOf(readShape(shape), 100, 100).layers[0], paths = ((((layer.content as ShapeLayerT).shapes[0].item as GroupShapeT).shapes[0].item) as GroupShapeT).shapes;
  return paths.filter((it) => it.itemType === ShapeItem.PathShape).map((it) => {
    const { vertices, closed } = (it.item as PathShapeT).path as StaticPathT;
    return { closed, corners: Array.from({ length: vertices.length / 6 }, (_, i) => vertices.slice(i * 6, i * 6 + 2).map((n) => Math.round(n))), vertices };
  });
}

test('a star is filled, outlined and trimmed, and the star itself stays as it was', async () => {
  const { it, shape } = await shapeOf(['star', { points: 6 }], ['fill', { color: [1, 0, 0] }, [1]], ['outline', { width: 0.1 }, [2]], ['trim', { start: 0.25, end: 0.5 }, [3]]);
  const made = single(shape);
  assert.deepEqual(made.paints.map((p) => [p.isOutline, p.color]), [[false, [1, 0, 0]], [true, [1, 1, 1]]]);
  assert.deepEqual(made.trims, [{ start: 0.25, end: 0.5, shift: 0, fillsToo: false }]);
  it.program.small_view(it.app, 1, 0, 0, 1);
  assert.equal(single(it.shapes.get(1)!).paints.length, 0);
});

test('a trim cuts the line, and the fill only if it is asked to', async () => {
  const layer = async (fill: number) => animationOf(readShape((await shapeOf(['ellipse'], ['fill', {}, [1]], ['outline', {}, [2]], ['trim', { fill }, [3]])).shape), 1280, 720).layers[0];
  assert.deepEqual(itemsOf(await layer(0)), [['EllipseShape', 'TrimShape', 'StrokeShape'], ['EllipseShape', 'FillShape']]);
  assert.deepEqual(itemsOf(await layer(1)), [['EllipseShape', 'TrimShape', 'StrokeShape', 'FillShape']]);
});

test('layers keep their blends, and those inside others are drawn on their own if they are blended', async () => {
  const nodes = (opacity: number): Parameters<typeof shapeOf> => [['star'], ['ellipse'], ['shapeLayers', { secondBlend: 2 }, [1, 2]], ['rectangle'], ['shapeLayers', { second: opacity }, [4, 3]]];
  const flat = animationOf(readShape((await shapeOf(...nodes(1))).shape), 1280, 720);
  assert.deepEqual([flat.layers.length, flat.precomps.length], [3, 0]);
  // The first in a file is on top: the ellipse.
  assert.deepEqual(flat.layers.map((it) => it.blendMode), [2, 0, 0]);
  const deep = animationOf(readShape((await shapeOf(...nodes(0.5))).shape), 1280, 720);
  assert.deepEqual([deep.layers.length, deep.precomps[0].layers.length], [2, 2]);
  assert.equal(deserialize(fileOf(readShape((await shapeOf(...nodes(0.5))).shape), 1280, 720)).layers.length, 2);
});

test('a fill after layers is for each of them', async () => {
  const it = readShape((await shapeOf(['star'], ['ellipse'], ['shapeLayers', {}, [1, 2]], ['fill', {}, [3]])).shape);
  assert.ok('layers' in it && it.layers.every(({ shape }) => 'paints' in shape && shape.paints.length === 1));
});

test('paths of SVGs', async () => {
  const square = [[-50, -50], [50, -50], [50, 50], [-50, 50]];
  for (const path of ['M0 0 L10 0 L10 10 L0 10 Z', 'm5,5h10v10h-10z', 'M0,0 10,0 10,10 0,10 0,0z', 'M0-0L1e1.0 10 10-0 10z']) {
    const lines = await linesOf(path);
    assert.deepEqual(lines?.map((it) => [it.closed, it.corners.map((c) => c.map((n) => n + 0))]), [[true, square]], path);
  }
  // Two arcs without spaces between their flags are a circle, and so are its four curves.
  const [circle] = (await linesOf('M0 5a5 5 0 0110 0a5 5 0 01-10 0z'))!;
  assert.deepEqual(circle.corners.map((c) => c.map((n) => n + 0)), [[-50, 0], [0, -50], [50, 0], [0, 50]]);
  assert.ok(circle.closed && Math.abs(Math.hypot(circle.vertices[4], circle.vertices[5]) - 27.6) < 0.1);
  // S mirrors the last handle, Q and T are curves too, and more numbers go on.
  assert.equal((await linesOf('M0 0 C0 5 5 5 5 0 S10 -5 10 0 Q12 4 14 0 T18 0 22 0'))![0].corners.length, 6);
  assert.equal((await linesOf('M0 0H5M0 5H5'))!.length, 2);
  for (const path of ['', 'hello', 'M', 'M0 0']) assert.equal(await linesOf(path), null, path);
});

test('a shape goes into images as well, but an image doesn’t go into shapes', () => {
  let flow = emptyFlow();
  for (const kind of ['star', 'blur', 'gradient', 'fill', 'render']) [flow] = edits.add(flow, kind, 0, 0);
  const nodes = edits.byId(flow), can = (from: number, to: number) => canConnect(nodes, { node: from, output: 0 }, to, 0);
  assert.deepEqual([can(1, 2), can(1, 4), can(3, 4), can(1, 5)], [true, true, false, false]);
});
