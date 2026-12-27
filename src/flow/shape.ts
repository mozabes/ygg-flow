/**
 * Shapes as the engine gives them (`Shape::write` in `engine/src/shape.rt`), and the ygga animation that each one is.
 */
import {
  AnimationT,
  FillRule,
  FilterItem,
  FilterT,
  GaussianBlurFilterT,
  MatteType,
  RepeaterShapeT,
  EllipseShapeT,
  FillShapeT,
  GroupShapeT,
  LayerContent,
  LayerT,
  PathShapeT,
  PathValue,
  PolystarShapeT,
  PolystarType,
  PrecompLayerT,
  PrecompT,
  RectShapeT,
  ScalarValue,
  ColorValue,
  ShapeItem,
  ShapeLayerT,
  ShapeT,
  StaticColorT,
  StaticPathT,
  StaticScalarT,
  StaticVectorT,
  StrokeShapeT,
  TransformT,
  TrimShapeT,
  VectorValue,
  packAnimation,
} from 'ygg-animation';

export interface Trim {
  start: number;
  end: number;
  shift: number;
  fillsToo: boolean;
}
export interface Paint {
  isOutline: boolean;
  color: [number, number, number];
  opacity: number;
  width: number;
  ends: number;
  corners: number;
  isEvenOdd: boolean;
}
export interface Single {
  source: number[];
  trims: Trim[];
  paints: Paint[];
}
/** The steps are down and not up, in heights of the picture. */
export interface Repeat {
  count: number;
  x: number;
  y: number;
  turn: number;
  grow: number;
  fade: number;
}
/** The first of the `copies` is moved by `first`. The second list of copies repeats what the first one made. */
export interface Copies {
  place: [number, number, number];
  first: [number, number];
  copies: Repeat[];
  shape: Shape;
}
export interface Masked {
  isInverted: boolean;
  soft: number;
  masked: Shape;
  mask: Shape;
}
/** The first layer is the lowest. */
export interface Layers {
  layers: { blend: number; opacity: number; shape: Shape }[];
}
export type Shape = Single | Layers | Copies | Masked;

export function readShape(list: ArrayLike<number>): Shape {
  let at = 0;
  const next = () => list[at++];
  const many = <T>(make: () => T): T[] => Array.from({ length: next() }, make);
  const read = (): Shape => {
    const what = next();
    if (what === 1) return { layers: many(() => ({ blend: next(), opacity: next(), shape: read() })) };
    if (what === 2)
      return {
        place: [next(), next(), next()],
        first: [next(), next()],
        copies: many(() => ({ count: next(), x: next(), y: next(), turn: next(), grow: next(), fade: next() })),
        shape: read(),
      };
    if (what === 3) return { isInverted: next() > 0, soft: next(), masked: read(), mask: read() };
    return {
      source: many(next),
      trims: many(() => ({ start: next(), end: next(), shift: next(), fillsToo: next() > 0 })),
      paints: many(() => ({
        isOutline: next() > 0,
        color: [next(), next(), next()],
        opacity: next(),
        width: next(),
        ends: next(),
        corners: next(),
        isEvenOdd: next() > 0,
      })),
    };
  };
  return read();
}

const scalar = (it: number) => [ScalarValue.StaticScalar, new StaticScalarT(it)] as const;
const vector = (x: number, y: number) => [VectorValue.StaticVector, new StaticVectorT(x, y)] as const;
const within = (n: number) => Math.min(1, Math.max(0, n));
const item = (type: ShapeItem, it: ShapeT['item']) => new ShapeT(type, it);

function placed(x: number, y: number, turn: number, opacity = 1, size = 1): TransformT {
  const it = new TransformT();
  [it.positionType, it.position] = vector(x, y);
  [it.scaleType, it.scale] = vector(100 * size, 100 * size);
  [it.rotationType, it.rotation] = scalar(turn);
  [it.opacityType, it.opacity] = scalar(within(opacity) * 100);
  return it;
}

/**
 * The outlines of a shape around 0, 0, in pixels of a picture this high. The second says whether none of them is
 * closed.
 */
function outlines([what, , , , ...own]: number[], high: number): [ShapeT[], boolean] {
  switch (what) {
    case 0: {
      const [width, height, corners] = own;
      return [
        [
          item(
            ShapeItem.RectShape,
            new RectShapeT(
              ...vector(0, 0),
              ...vector(width * high, height * high),
              ...scalar((within(corners) * Math.min(width, height) * high) / 2),
            ),
          ),
        ],
        false,
      ];
    }
    case 1:
      return [
        [item(ShapeItem.EllipseShape, new EllipseShapeT(...vector(0, 0), ...vector(own[0] * high, own[1] * high)))],
        false,
      ];
    case 2: {
      const [shape, points, size, inside, round] = own;
      const far = (size * high) / 2;
      return [
        [
          item(
            ShapeItem.PolystarShape,
            new PolystarShapeT(
              shape === 1 ? PolystarType.Polygon : PolystarType.Star,
              ...vector(0, 0),
              ...scalar(Math.max(3, Math.round(points))),
              ...scalar(0),
              ...scalar(far),
              ...scalar(round * 100),
              ...scalar(far * inside),
              ...scalar(round * 100),
            ),
          ),
        ],
        false,
      ];
    }
    default: {
      const [size, count, ...rest] = own;
      const made: ShapeT[] = [];
      let at = 0;
      let isOpen = true;
      for (let i = 0; i < count; i++) {
        const [isClosed, corners] = [rest[at] > 0, rest[at + 1]];
        const from = at + 2;
        at = from + corners * 6;
        if (isClosed) isOpen = false;
        made.push(
          item(
            ShapeItem.PathShape,
            new PathShapeT(
              PathValue.StaticPath,
              new StaticPathT(
                rest.slice(from, at).map((it) => it * size * high),
                isClosed,
              ),
            ),
          ),
        );
      }
      return [made, isOpen];
    }
  }
}

function painted(it: Paint, high: number): ShapeT {
  const color = [
    ColorValue.StaticColor,
    new StaticColorT(...(it.color.map(within) as [number, number, number]), 1),
  ] as const;
  const opacity = scalar(within(it.opacity) * 100);
  return it.isOutline
    ? item(
        ShapeItem.StrokeShape,
        new StrokeShapeT(...color, ...opacity, ...scalar(Math.max(0, it.width) * high), it.ends, it.corners),
      )
    : item(
        ShapeItem.FillShape,
        new FillShapeT(...color, ...opacity, it.isEvenOdd ? FillRule.EvenOdd : FillRule.NonZero),
      );
}

/** One outline with its colors, as a group in the middle of what it draws. */
function drawing(it: Single, wide: number, high: number): ShapeT {
  const [, x, y, turn] = it.source;
  const [paths, isOpen] = outlines(it.source, high);
  // What has no color yet is white, so that it can be seen.
  const paints: Paint[] = it.paints.length
    ? it.paints
    : [{ isOutline: isOpen, color: [1, 1, 1], opacity: 1, width: 0.01, ends: 1, corners: 1, isEvenOdd: false }];
  const groups: ShapeT[] = [];
  let last = '';
  // In a file the first is on top.
  for (const paint of [...paints].reverse()) {
    const trims = it.trims.filter((t) => paint.isOutline || t.fillsToo);
    const key = trims.map((t) => it.trims.indexOf(t)).join();
    // Colors with the same trims share their outlines.
    if (groups.length && key === last)
      (groups[groups.length - 1].item as GroupShapeT).shapes.push(painted(paint, high));
    else {
      groups.push(
        item(
          ShapeItem.GroupShape,
          new GroupShapeT(
            [
              ...paths,
              ...trims.map((t) =>
                item(
                  ShapeItem.TrimShape,
                  new TrimShapeT(
                    ...scalar(within(t.start) * 100),
                    ...scalar(within(t.end) * 100),
                    ...scalar(t.shift * 360),
                  ),
                ),
              ),
              painted(paint, high),
            ],
            placed(0, 0, 0),
          ),
        ),
      );
    }
    last = key;
  }
  return item(
    ShapeItem.GroupShape,
    new GroupShapeT(groups, placed((0.5 + x * 0.5) * wide, (0.5 - y * 0.5) * high, turn)),
  );
}

/**
 * All that is drawn of a shape as one list, with the first on top, or null if a part of it has to be blended or masked.
 */
function plain(shape: Shape, wide: number, high: number): ShapeT[] | null {
  if ('source' in shape) return [drawing(shape, wide, high)];
  if ('masked' in shape) return null;
  if ('layers' in shape) {
    const all = shape.layers.map((it) => (it.blend === 0 && it.opacity >= 1 ? plain(it.shape, wide, high) : null));
    return all.every((it) => it !== null) ? all.reverse().flat() : null;
  }
  const inside = plain(shape.shape, wide, high);
  const {
    place: [x, y, turn],
    first,
  } = shape;
  if (!inside) return null;
  const repeats = shape.copies.map((it) => {
    const made = new RepeaterShapeT();
    [made.copiesType, made.copies] = scalar(it.count);
    made.transform = placed(it.x * high, it.y * high, it.turn, 1, it.grow);
    [made.startOpacityType, made.startOpacity] = scalar(100);
    [made.endOpacityType, made.endOpacity] = scalar(it.count > 1 ? within(it.fade) * 100 : 100);
    return item(ShapeItem.RepeaterShape, made);
  });
  const moved = item(
    ShapeItem.GroupShape,
    new GroupShapeT(inside, placed(first[0] * high - wide / 2, first[1] * high - high / 2, 0)),
  );
  return [
    item(
      ShapeItem.GroupShape,
      new GroupShapeT([moved, ...repeats], placed((0.5 + x * 0.5) * wide, (0.5 - y * 0.5) * high, turn)),
    ),
  ];
}

/** Where each copy goes, with the first on top, for shapes that a repeater can't take. */
function places({ place: [x, y, turn], first, copies }: Copies, wide: number, high: number): TransformT[] {
  type Place = { x: number; y: number; turn: number; size: number; opacity: number };
  const moved = (it: Place, dx: number, dy: number) => {
    const a = (it.turn * Math.PI) / 180;
    return {
      ...it,
      x: it.x + it.size * (dx * Math.cos(a) - dy * Math.sin(a)),
      y: it.y + it.size * (dx * Math.sin(a) + dy * Math.cos(a)),
    };
  };
  let all: Place[] = [{ x: 0, y: 0, turn: 0, size: 1, opacity: 1 }];
  for (const it of copies)
    all = Array.from({ length: it.count }, (_, k) => {
      const step: Place = {
        x: it.x * k * high,
        y: it.y * k * high,
        turn: it.turn * k,
        size: it.grow ** k,
        opacity: it.count > 1 ? 1 + (within(it.fade) - 1) * (k / (it.count - 1)) : 1,
      };
      return all.map((p) => ({
        ...moved(step, p.x, p.y),
        turn: step.turn + p.turn,
        size: step.size * p.size,
        opacity: step.opacity * p.opacity,
      }));
    }).flat();
  const whole: Place = { x: (0.5 + x * 0.5) * wide, y: (0.5 - y * 0.5) * high, turn, size: 1, opacity: 1 };
  return all.map((p) => {
    const at = moved(
      { ...moved(whole, p.x, p.y), turn: turn + p.turn, size: p.size, opacity: p.opacity },
      first[0] * high - wide / 2,
      first[1] * high - high / 2,
    );
    return placed(at.x, at.y, at.turn, at.opacity, at.size);
  });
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
    if ('source' in shape)
      return [layerOf(LayerContent.ShapeLayer, new ShapeLayerT([drawing(shape, wide, high)]), blend, opacity)];
    const inside = 'layers' in shape ? together(shape) : 'masked' in shape ? masked(shape) : copied(shape);
    if (blend === 0 && opacity >= 1) return inside;
    return [alone(inside, blend, opacity)];
  };
  /** Layers that are blended together are first drawn on their own. */
  const alone = (inside: LayerT[], blend = 0, opacity = 1) => {
    it.precomps.push(new PrecompT(`layers ${it.precomps.length + 1}`, numbered(inside.reverse())));
    return layerOf(LayerContent.PrecompLayer, new PrecompLayerT(it.precomps.length - 1), blend, opacity);
  };
  /** What lies on each other without a blend is one layer, as each layer takes time. */
  const together = ({ layers: all }: Layers) => {
    const made: LayerT[] = [];
    let last: ShapeLayerT | null = null;
    for (const each of all) {
      const list = each.blend === 0 && each.opacity >= 1 ? plain(each.shape, wide, high) : null;
      if (list && last) last.shapes.unshift(...list);
      else if (list) made.push(layerOf(LayerContent.ShapeLayer, (last = new ShapeLayerT(list)), 0, 1));
      else {
        last = null;
        made.push(...layers(each.shape, each.blend, each.opacity));
      }
    }
    return made;
  };
  const copied = (shape: Copies) => {
    const list = plain(shape, wide, high);
    if (list) return [layerOf(LayerContent.ShapeLayer, new ShapeLayerT(list), 0, 1)];
    alone(layers(shape.shape));
    const which = it.precomps.length - 1;
    return places(shape, wide, high)
      .reverse()
      .map((place) => {
        const layer = layerOf(LayerContent.PrecompLayer, new PrecompLayerT(which), 0, 1);
        layer.transform = place;
        return layer;
      });
  };
  const masked = ({ masked: shape, mask, isInverted, soft }: Masked) => {
    const one = (all: LayerT[]) => (all.length === 1 && all[0].blendMode === 0 ? all[0] : alone(all));
    const shown = one(layers(shape));
    const over = one(layers(mask));
    shown.matteType = isInverted ? MatteType.InvertedAlpha : MatteType.Alpha;
    over.isMatteSource = true;
    if (soft > 0) {
      const blur = new GaussianBlurFilterT();
      [blur.blurrinessType, blur.blurriness] = scalar(soft * high * 0.5);
      over.filters = [new FilterT(FilterItem.GaussianBlurFilter, blur)];
    }
    // It goes for the layer below it.
    return [shown, over];
  };
  it.layers = numbered(layers(shape).reverse());
  return it;
}
function numbered(layers: LayerT[]): LayerT[] {
  layers.forEach((it, i) => {
    it.index = i + 1;
    it.uid = i + 1;
  });
  return layers;
}

export const fileOf = (shape: Shape, wide: number, high: number): Uint8Array =>
  packAnimation(animationOf(shape, wide, high));
