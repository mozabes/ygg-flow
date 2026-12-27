import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ShapeItem,
  deserialize,
  type GroupShapeT,
  type LayerT,
  type ShapeLayerT,
  type StaticPathT,
  type PathShapeT,
} from 'ygg-animation';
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
    inputs.forEach((from, i) => {
      if (from) flow = edits.connect(flow, { node: from, output: 0 }, id, i);
    });
  }
  const it = await openFake();
  it.setFlow(flow);
  it.run([nodes.length], 0);
  it.program.small_view(it.app, nodes.length, 0, 0, 1);
  return { it, shape: it.shapes.get(nodes.length)! };
}
const single = (numbers: number[]) => {
  const it = readShape(numbers);
  assert.ok('source' in it);
  return it;
};
const itemsOf = (layer: LayerT) =>
  ((layer.content as ShapeLayerT).shapes[0].item as GroupShapeT).shapes.map((it) =>
    (it.item as GroupShapeT).shapes.map((s) => ShapeItem[s.itemType]),
  );
/** The lines of a path: closed or not, and each corner's place, in a picture that is 100 high. */
async function linesOf(path: string) {
  const { shape } = await shapeOf(['path', { path, size: 1 }]);
  if (!shape) return null;
  const layer = animationOf(readShape(shape), 100, 100).layers[0];
  const paths = (((layer.content as ShapeLayerT).shapes[0].item as GroupShapeT).shapes[0].item as GroupShapeT).shapes;
  return paths
    .filter((it) => it.itemType === ShapeItem.PathShape)
    .map((it) => {
      const { vertices, closed } = (it.item as PathShapeT).path as StaticPathT;
      return {
        closed,
        corners: Array.from({ length: vertices.length / 6 }, (_, i) =>
          vertices.slice(i * 6, i * 6 + 2).map((n) => Math.round(n)),
        ),
        vertices,
      };
    });
}

test('a star is filled, outlined and trimmed, and the star itself stays as it was', async () => {
  const { it, shape } = await shapeOf(
    ['star', { points: 6 }],
    ['fill', { color: [1, 0, 0] }, [1]],
    ['outline', { width: 0.1 }, [2]],
    ['trim', { start: 0.25, end: 0.5 }, [3]],
  );
  const made = single(shape);
  assert.deepEqual(
    made.paints.map((p) => [p.isOutline, p.color]),
    [
      [false, [1, 0, 0]],
      [true, [1, 1, 1]],
    ],
  );
  assert.deepEqual(made.trims, [{ start: 0.25, end: 0.5, shift: 0, fillsToo: false }]);
  it.program.small_view(it.app, 1, 0, 0, 1);
  assert.equal(single(it.shapes.get(1)!).paints.length, 0);
});

test('a trim cuts the line, and the fill only if it is asked to', async () => {
  const layer = async (fill: number) =>
    animationOf(
      readShape((await shapeOf(['ellipse'], ['fill', {}, [1]], ['outline', {}, [2]], ['trim', { fill }, [3]])).shape),
      1280,
      720,
    ).layers[0];
  assert.deepEqual(itemsOf(await layer(0)), [
    ['EllipseShape', 'TrimShape', 'StrokeShape'],
    ['EllipseShape', 'FillShape'],
  ]);
  assert.deepEqual(itemsOf(await layer(1)), [['EllipseShape', 'TrimShape', 'StrokeShape', 'FillShape']]);
});

test('layers keep their blends, and those inside others are drawn on their own if they are blended', async () => {
  const nodes = (opacity: number): Parameters<typeof shapeOf> => [
    ['star'],
    ['ellipse'],
    ['shapeLayers', { secondBlend: 2 }, [1, 2]],
    ['rectangle'],
    ['shapeLayers', { second: opacity }, [4, 3]],
  ];
  const flat = animationOf(readShape((await shapeOf(...nodes(1))).shape), 1280, 720);
  assert.deepEqual([flat.layers.length, flat.precomps.length], [3, 0]);
  // The first in a file is on top: the ellipse.
  assert.deepEqual(
    flat.layers.map((it) => it.blendMode),
    [2, 0, 0],
  );
  const deep = animationOf(readShape((await shapeOf(...nodes(0.5))).shape), 1280, 720);
  assert.deepEqual([deep.layers.length, deep.precomps[0].layers.length], [2, 2]);
  assert.equal(deserialize(fileOf(readShape((await shapeOf(...nodes(0.5))).shape), 1280, 720)).layers.length, 2);
});

test('a fill after layers is for each of them', async () => {
  const it = readShape((await shapeOf(['star'], ['ellipse'], ['shapeLayers', {}, [1, 2]], ['fill', {}, [3]])).shape);
  assert.ok('layers' in it && it.layers.every(({ shape }) => 'paints' in shape && shape.paints.length === 1));
});

test('paths of SVGs', async () => {
  const square = [
    [-50, -50],
    [50, -50],
    [50, 50],
    [-50, 50],
  ];
  for (const path of [
    'M0 0 L10 0 L10 10 L0 10 Z',
    'm5,5h10v10h-10z',
    'M0,0 10,0 10,10 0,10 0,0z',
    'M0-0L1e1.0 10 10-0 10z',
  ]) {
    const lines = await linesOf(path);
    assert.deepEqual(
      lines?.map((it) => [it.closed, it.corners.map((c) => c.map((n) => n + 0))]),
      [[true, square]],
      path,
    );
  }
  // Two arcs without spaces between their flags are a circle, and so are its four curves.
  const [circle] = (await linesOf('M0 5a5 5 0 0110 0a5 5 0 01-10 0z'))!;
  assert.deepEqual(
    circle.corners.map((c) => c.map((n) => n + 0)),
    [
      [-50, 0],
      [0, -50],
      [50, 0],
      [0, 50],
    ],
  );
  assert.ok(circle.closed && Math.abs(Math.hypot(circle.vertices[4], circle.vertices[5]) - 27.6) < 0.1);
  // S mirrors the last handle, Q and T are curves too, and more numbers go on.
  assert.equal((await linesOf('M0 0 C0 5 5 5 5 0 S10 -5 10 0 Q12 4 14 0 T18 0 22 0'))![0].corners.length, 6);
  assert.equal((await linesOf('M0 0H5M0 5H5'))!.length, 2);
  for (const path of ['', 'hello', 'M', 'M0 0']) assert.equal(await linesOf(path), null, path);
});

test('a shape goes into images as well, but an image doesn’t go into shapes', () => {
  let flow = emptyFlow();
  for (const kind of ['star', 'blur', 'gradient', 'fill', 'render']) [flow] = edits.add(flow, kind, 0, 0);
  const nodes = edits.byId(flow);
  const can = (from: number, to: number) => canConnect(nodes, { node: from, output: 0 }, to, 0);
  assert.deepEqual([can(1, 2), can(1, 4), can(3, 4), can(1, 5)], [true, true, false, false]);
});

/** How high and wide the outlines of a shape are, from its middle, in heights of the picture. */
function boxOf(numbers: number[]) {
  const it = single(numbers);
  const [, , , , , count, ...rest] = it.source;
  const box = { count, corners: 0, left: 9, right: -9, top: 9, bottom: -9 };
  for (let i = 0, at = 0; i < count; i++) {
    const end = at + 2 + rest[at + 1] * 6;
    for (let k = at + 2; k < end; k += 6) {
      box.corners++;
      [box.left, box.right, box.top, box.bottom] = [
        Math.min(box.left, rest[k]),
        Math.max(box.right, rest[k]),
        Math.min(box.top, rest[k + 1]),
        Math.max(box.bottom, rest[k + 1]),
      ];
    }
    at = end;
  }
  return box;
}
const near = (a: number, b: number, by = 0.002) => assert.ok(Math.abs(a - b) < by, `${a} isn’t ${b}`);

test('a morph is one shape, then the other, and between them in between', async () => {
  const at = async (amount: number) =>
    (
      await shapeOf(
        ['rectangle', { width: 0.4, height: 0.4, x: -0.5 }],
        ['fill', { color: [1, 0, 0] }, [1]],
        ['ellipse', { width: 0.8, height: 0.8, x: 0.5 }],
        ['fill', { color: [0, 0, 1], opacity: 0.5 }, [3]],
        ['morph', { amount }, [2, 4]],
      )
    ).shape;
  assert.equal(single(await at(0)).source[0], 0);
  assert.equal(single(await at(1)).source[0], 1);
  const half = await at(0.5);
  const box = boxOf(half);
  const [paint] = single(half).paints;
  near(box.right - box.left, 0.6, 0.02);
  near((box.right + box.left) / 2, 0, 0.02);
  assert.deepEqual([paint.color, paint.opacity], [[0.5, 0, 0.5], 0.75]);
  // It doesn't jump when it starts.
  const start = boxOf(await at(0.0001));
  near(start.right - start.left, 0.4);
  near((start.right + start.left) / 2, -0.5 * 0.5 * (1280 / 720));
});

test('a morph finds partners for lines, colors and shapes, and shapes without one come out of a point', async () => {
  const dot = 'M0 0h10v10h-10zM20 0h10v10h-10z';
  const { shape } = await shapeOf(
    ['path', { path: dot }],
    ['outline', {}, [1]],
    ['ellipse'],
    ['shapeLayers', {}, [3, 1]],
    ['morph', { amount: 0.25 }, [2, 4]],
  );
  const made = readShape(shape);
  assert.ok('layers' in made && made.layers.length === 2);
  const [first] = made.layers.map(
    (it) => it.shape as { source: number[]; paints: { isOutline: boolean; opacity: number }[] },
  );
  // Two lines into one: the other one shrinks. The outline fades, and the white fill comes.
  assert.equal(first.source[5], 2);
  assert.deepEqual(
    first.paints.map((it) => [it.isOutline, it.opacity]),
    [
      [false, 0.25],
      [true, 0.75],
    ],
  );
});

test('shapes are joined, cut out, and kept where both or one are', async () => {
  const boxes = await Promise.all(
    [0, 1, 2, 3].map(async (how) =>
      boxOf(
        (
          await shapeOf(
            ['rectangle', { width: 0.4, height: 0.4 }],
            ['rectangle', { width: 0.4, height: 0.4, x: 0.2 * (720 / 1280) * 2 }],
            ['combine', { how }, [1, 2]],
          )
        ).shape,
      ),
    ),
  );
  const widths = boxes.map((it) => it.right - it.left);
  [0.6, 0.2, 0.2, 0.6].forEach((it, i) => near(widths[i], it));
  near(boxes[1].right, 0);
  near(boxes[2].left, 0);
  assert.equal(boxes[3].count, 2);
  // Copies can cut too.
  const holes = boxOf(
    (
      await shapeOf(
        ['rectangle', { width: 1, height: 1 }],
        ['ellipse', { width: 0.1, height: 0.1 }],
        ['shapeCopies', { count: 6 }, [2]],
        ['combine', { how: 1 }, [1, 3]],
      )
    ).shape,
  );
  assert.equal(holes.count, 7);
});

test('copies are the player’s own, unless what is copied has blends in it', async () => {
  const line: Parameters<typeof shapeOf> = [['star'], ['shapeCopies', { how: 0, count: 4 }, [1]]];
  const plain = animationOf(readShape((await shapeOf(...line)).shape), 1280, 720);
  assert.deepEqual([plain.layers.length, plain.precomps.length], [1, 0]);
  const mixed = animationOf(
    readShape(
      (
        await shapeOf(
          ['star'],
          ['ellipse'],
          ['shapeLayers', { secondBlend: 1 }, [1, 2]],
          ['shapeCopies', { how: 0, count: 4 }, [3]],
        )
      ).shape,
    ),
    1280,
    720,
  );
  assert.deepEqual([mixed.layers.length, mixed.precomps.length, mixed.precomps[0].layers.length], [4, 1, 2]);
  const { shape } = await shapeOf(['star'], ['shapeCopies', { how: 1, count: 4, rows: 3 }, [1]], ['fill', {}, [2]]);
  const copies = readShape(shape);
  assert.ok(
    'copies' in copies &&
      copies.copies.map((it) => it.count).join() === '4,3' &&
      'paints' in copies.shape &&
      copies.shape.paints.length === 1,
  );
});

test('a mask is a matte over its shape', async () => {
  const { layers } = animationOf(
    readShape((await shapeOf(['star'], ['ellipse'], ['shapeMask', { soft: 0.1, invert: 1 }, [1, 2]])).shape),
    1280,
    720,
  );
  assert.deepEqual(
    layers.map((it) => [it.isMatteSource, it.matteType, it.filters.length]),
    [
      [true, 0, 1],
      [false, 2, 0],
    ],
  );
});

test('a drawing of the page: parts with their colors, fitted together', async () => {
  const it = await openFake();
  let [flow] = edits.add(emptyFlow(), 'svg', 0, 0);
  flow = edits.set(flow, 1, 'size', 0.5);
  it.setFlow(flow);
  const drawing =
    'fitted\n2 0 0 2 0 0|1 0 0 1 1||M0 0h10v10h-10z\n1 0 0 1 0 0||0 1 0 0.5 4 1 1|M20 0h20v20h-20z\nnonsense';
  it.give(new TextEncoder().encode(drawing));
  it.program.take_drawing(it.app, 1);
  it.run([1], 0);
  it.program.small_view(it.app, 1, 0, 0, 1);
  const made = readShape(it.shapes.get(1)!);
  assert.ok('layers' in made && made.layers.length === 2);
  const [a, b] = made.layers.map(
    (l) => l.shape as { source: number[]; paints: { isOutline: boolean; isEvenOdd: boolean; width: number }[] },
  );
  assert.deepEqual([a.paints[0].isEvenOdd, b.paints[0].isOutline], [true, true]);
  // 40 wide becomes half of the picture's height, and so does the line's width.
  near(b.paints[0].width, 4 / 40 / 2);
  near(a.source[8], -0.5);
});
