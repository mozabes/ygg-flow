/** Shapes as the engine gives them (`Shape::write` in `engine/src/shape.rt`), and the ygga animation that each one is. */
import {
  AnimationT, EllipseShapeT, FillShapeT, GroupShapeT, LayerContent, LayerT, PathShapeT, PathValue, PolystarShapeT, PolystarType, PrecompLayerT, PrecompT, RectShapeT, ScalarValue,
  ColorValue, ShapeItem, ShapeLayerT, ShapeT, StaticColorT, StaticPathT, StaticScalarT, StaticVectorT, StrokeShapeT, TransformT, TrimShapeT, VectorValue, packAnimation,
} from 'ygg-animation';

export interface Trim { start: number; end: number; shift: number; fillsToo: boolean }
export interface Paint { isOutline: boolean; color: [number, number, number]; opacity: number; width: number; ends: number; corners: number }
export interface Single { source: number[]; trims: Trim[]; paints: Paint[] }
/** The first layer is the lowest. */
export type Shape = Single | { layers: { blend: number; opacity: number; shape: Shape }[] };

export function readShape(list: ArrayLike<number>): Shape {
  let at = 0;
  const next = () => list[at++], many = <T>(make: () => T): T[] => Array.from({ length: next() }, make);
  const read = (): Shape => {
    if (next() === 1) return { layers: many(() => ({ blend: next(), opacity: next(), shape: read() })) };
    return {
      source: many(next),
      trims: many(() => ({ start: next(), end: next(), shift: next(), fillsToo: next() > 0 })),
      paints: many(() => ({ isOutline: next() > 0, color: [next(), next(), next()], opacity: next(), width: next(), ends: next(), corners: next() })),
    };
  };
  return read();
}

const scalar = (it: number) => [ScalarValue.StaticScalar, new StaticScalarT(it)] as const;
const vector = (x: number, y: number) => [VectorValue.StaticVector, new StaticVectorT(x, y)] as const;
const within = (n: number) => Math.min(1, Math.max(0, n));
const item = (type: ShapeItem, it: ShapeT['item']) => new ShapeT(type, it);

function placed(x: number, y: number, turn: number, opacity = 1): TransformT {
  const it = new TransformT();
  [it.positionType, it.position] = vector(x, y);
  [it.scaleType, it.scale] = vector(100, 100);
  [it.rotationType, it.rotation] = scalar(turn);
  [it.opacityType, it.opacity] = scalar(within(opacity) * 100);
  return it;
}

/** The outlines of a shape around 0, 0, in pixels of a picture this high. The second says whether none of them is closed. */
function outlines([what, , , , ...own]: number[], high: number): [ShapeT[], boolean] {
  switch (what) {
    case 0: {
      const [width, height, corners] = own;
      return [[item(ShapeItem.RectShape, new RectShapeT(...vector(0, 0), ...vector(width * high, height * high), ...scalar((within(corners) * Math.min(width, height) * high) / 2)))], false];
    }
    case 1: return [[item(ShapeItem.EllipseShape, new EllipseShapeT(...vector(0, 0), ...vector(own[0] * high, own[1] * high)))], false];
    case 2: {
      const [shape, points, size, inside, round] = own, far = (size * high) / 2;
      return [[item(ShapeItem.PolystarShape, new PolystarShapeT(
        shape === 1 ? PolystarType.Polygon : PolystarType.Star, ...vector(0, 0), ...scalar(Math.max(3, Math.round(points))), ...scalar(0), ...scalar(far), ...scalar(round * 100), ...scalar(far * inside), ...scalar(round * 100),
      ))], false];
    }
    default: {
      const [size, count, ...rest] = own, made: ShapeT[] = [];
      let at = 0, isOpen = true;
      for (let i = 0; i < count; i++) {
        const [isClosed, corners] = [rest[at] > 0, rest[at + 1]], from = at + 2;
        at = from + corners * 6;
        if (isClosed) isOpen = false;
        made.push(item(ShapeItem.PathShape, new PathShapeT(PathValue.StaticPath, new StaticPathT(rest.slice(from, at).map((it) => it * size * high), isClosed))));
      }
      return [made, isOpen];
    }
  }
}

function painted(it: Paint, high: number): ShapeT {
  const color = [ColorValue.StaticColor, new StaticColorT(...it.color.map(within) as [number, number, number], 1)] as const, opacity = scalar(within(it.opacity) * 100);
  return it.isOutline
    ? item(ShapeItem.StrokeShape, new StrokeShapeT(...color, ...opacity, ...scalar(Math.max(0, it.width) * high), it.ends, it.corners))
    : item(ShapeItem.FillShape, new FillShapeT(...color, ...opacity));
}

/** One outline with its colors, as a group in the middle of what it draws. */
function drawing(it: Single, wide: number, high: number): ShapeT {
  const [, x, y, turn] = it.source, [paths, isOpen] = outlines(it.source, high);
  // What has no color yet is white, so that it can be seen.
  const paints = it.paints.length ? it.paints : [{ isOutline: isOpen, color: [1, 1, 1], opacity: 1, width: 0.01, ends: 1, corners: 1 } as Paint];
  const groups: ShapeT[] = [];
  let last = '';
  // In a file the first is on top.
  for (const paint of [...paints].reverse()) {
    const trims = it.trims.filter((t) => paint.isOutline || t.fillsToo), key = trims.map((t) => it.trims.indexOf(t)).join();
    // Colors with the same trims share their outlines.
    if (groups.length && key === last) (groups[groups.length - 1].item as GroupShapeT).shapes.push(painted(paint, high));
    else {
      groups.push(item(ShapeItem.GroupShape, new GroupShapeT([
        ...paths, ...trims.map((t) => item(ShapeItem.TrimShape, new TrimShapeT(...scalar(within(t.start) * 100), ...scalar(within(t.end) * 100), ...scalar(t.shift * 360)))), painted(paint, high),
      ], placed(0, 0, 0))));
    }
    last = key;
  }
  return item(ShapeItem.GroupShape, new GroupShapeT(groups, placed((0.5 + x * 0.5) * wide, (0.5 - y * 0.5) * high, turn)));
}

/** A shape as an animation of one frame, in a picture of this size. */
export function animationOf(shape: Shape, wide: number, high: number): AnimationT {
  const it = new AnimationT('1', 'Shape', wide, high, 60, 0, 1);
  const layerOf = (type: LayerContent, content: LayerT['content'], blend: number, opacity: number) => {
    const layer = new LayerT(type, content);
    [layer.outPoint, layer.transform, layer.blendMode] = [1, placed(0, 0, 0, opacity), blend];
    return layer;
  };
  /** The lowest first, though in a file the first is on top. */
  const layers = (shape: Shape, blend = 0, opacity = 1): LayerT[] => {
    if (!('layers' in shape)) return [layerOf(LayerContent.ShapeLayer, new ShapeLayerT([drawing(shape, wide, high)]), blend, opacity)];
    const inside = shape.layers.flatMap((it) => layers(it.shape, it.blend, it.opacity));
    if (blend === 0 && opacity >= 1) return inside;
    // Layers that are blended together are first drawn on their own.
    it.precomps.push(new PrecompT(`layers ${it.precomps.length + 1}`, numbered(inside.reverse())));
    return [layerOf(LayerContent.PrecompLayer, new PrecompLayerT(it.precomps.length - 1), blend, opacity)];
  };
  it.layers = numbered(layers(shape).reverse());
  return it;
}
function numbered(layers: LayerT[]): LayerT[] {
  layers.forEach((it, i) => { it.index = i + 1; it.uid = i + 1; });
  return layers;
}

export const fileOf = (shape: Shape, wide: number, high: number): Uint8Array => packAnimation(animationOf(shape, wide, high));
