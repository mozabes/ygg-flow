/**
 * Writes "Paper": a high sheet of colored paper, and pieces cut from it that turn over its edge, which dance to the
 * music. Run it with `node --experimental-strip-types scripts/paper.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

// ── What is cut ──

type Point = [number, number] | [number, number, 1];
/**
 * The large pieces: how far along the edge, and how far out of it, about 1 at most. They begin and end on the edge,
 * where they hang.
 * A third number makes a sharp corner. The hole that a piece leaves is the same outline on the other side of the edge.
 */
const PIECES: Point[][] = [
  [
    [-0.3, 0, 1],
    [-0.33, 0.27],
    [-0.42, 0.52],
    [-0.36, 0.82],
    [-0.15, 0.95],
    [0.03, 0.8],
    [0.08, 0.58, 1],
    [0.2, 0.66],
    [0.46, 0.9, 1],
    [0.44, 0.52],
    [0.3, 0.26],
    [0.32, 0, 1],
  ],
  [
    [-0.5, 0, 1],
    [-0.45, 0.3],
    [-0.22, 0.51],
    [0.1, 0.53],
    [0.37, 0.36],
    [0.48, 0, 1],
  ],
  [
    [-0.22, 0, 1],
    [-0.19, 0.35],
    [-0.27, 0.7],
    [-0.12, 1.08, 1],
    [0.1, 0.66],
    [0.22, 0.3],
    [0.22, 0, 1],
  ],
  [
    [-0.22, 0, 1],
    [-0.25, 0.4],
    [-0.12, 0.76],
    [0.18, 0.97],
    [0.56, 0.9, 1],
    [0.32, 0.7],
    [0.17, 0.42],
    [0.2, 0, 1],
  ],
  [
    [-0.4, 0, 1],
    [-0.51, 0.24],
    [-0.33, 0.48],
    [-0.38, 0.8],
    [-0.08, 1.0],
    [0.2, 0.82],
    [0.17, 0.52],
    [0.46, 0.34],
    [0.42, 0, 1],
  ],
  [
    [-0.5, 0, 1],
    [-0.49, 0.48],
    [-0.16, 0.84],
    [0.27, 0.8],
    [0.52, 0.42],
    [0.5, 0, 1],
    [0.24, 0, 1],
    [0.21, 0.32],
    [0.02, 0.47],
    [-0.18, 0.36],
    [-0.24, 0, 1],
  ],
  [
    [-0.32, 0, 1],
    [-0.1, 0.48],
    [0.06, 1.08, 1],
    [0.27, 0.58],
    [0.34, 0, 1],
  ],
  [
    [-0.25, 0, 1],
    [-0.5, 0.28],
    [-0.46, 0.63],
    [-0.12, 0.79],
    [0.22, 0.64],
    [0.53, 0.74, 1],
    [0.44, 0.34],
    [0.26, 0, 1],
  ],
];
const CORNERS = 72;

/**
 * An outline as scissors would cut it: long bites, each a little straighter than it should be, with a slight kink
 * between them.
 */
function cut(list: Point[], seed: number): [number, number][] {
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = list.length;
  const minus = (a: Point, b: Point): [number, number] => [a[0] - b[0], a[1] - b[1]];
  const far = (a: [number, number]) => Math.hypot(...a) + 1e-9;
  const along = (p: Point, q: Point, r: Point): [number, number] => {
    const a = minus(q, p);
    const b = minus(r, q);
    const u = far(a);
    const v = far(b);
    return [((a[0] / u) * v + (b[0] / v) * u) / (u + v), ((a[1] / u) * v + (b[1] / v) * u) / (u + v)];
  };
  const curve: [number, number][] = [];
  const kinks: number[] = [];
  let since = 9;
  let want = 0;
  for (let i = 0; i < n; i++) {
    const p = list[(i + n - 1) % n];
    const q = list[i];
    const r = list[(i + 1) % n];
    const s = list[(i + 2) % n];
    const chord = minus(r, q);
    const long = far(chord);
    let one = along(p, q, r).map((x) => x * long);
    let two = along(q, r, s).map((x) => x * long);
    if (q[2] && r[2]) one = two = chord;
    else if (q[2]) one = chord.map((x, k) => 1.5 * x - 0.5 * two[k]);
    else if (r[2]) two = chord.map((x, k) => 1.5 * x - 0.5 * one[k]);
    const steps = Math.max(2, Math.round(long / 0.01));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const a = 2 * t ** 3 - 3 * t ** 2 + 1;
      const b = t ** 3 - 2 * t ** 2 + t;
      const c = 1 - a;
      const d = t ** 3 - t ** 2;
      if ((k === 0 && q[2]) || since >= want) {
        kinks.push(curve.length);
        since = 0;
        want = 0.12 * (0.6 + random());
      }
      curve.push(
        [0, 1].map((e) => a * (q[e] as number) + b * one[e] + c * (r[e] as number) + d * two[e]) as [number, number],
      );
      since += long / steps;
    }
  }
  const bent = curve.map((it) => [...it] as [number, number]);
  kinks.forEach((start, k) => {
    const end = kinks[(k + 1) % kinks.length];
    const many = (end - start + curve.length) % curve.length || curve.length;
    for (let j = 0; j < many; j++) {
      const at = (start + j) % curve.length;
      const t = j / many;
      bent[at] = [0, 1].map((e) => curve[at][e] * 0.8 + (curve[start][e] * (1 - t) + curve[end][e] * t) * 0.2) as [
        number,
        number,
      ];
    }
  });
  // As many corners for each piece, and always the sharp ones and the kinks.
  const kept = new Set(kinks);
  for (let j = 0; kept.size < CORNERS && j < bent.length; j++) kept.add(Math.floor(((j * 0.618034) % 1) * bent.length));
  return [...kept]
    .sort((a, b) => a - b)
    .slice(0, CORNERS)
    .map((it) => bent[it]);
}

const [WHITE, BLUE, RED, YELLOW, PINK, GREEN] = [0, 1, 2, 3, 4, 5];
interface Composition {
  /** A place on the edge, and which way is out of the sheet, in degrees: 0 is right and 90 is down. */
  at: [number, number];
  out: number;
  color: number;
  /** Two sheets that lie deep below: their color, and how far they stick out of the edge. */
  deep: [number, number][];
  /**
   * Piece, place along the edge, size, color of its back, and -1 to mirror it. The first is the largest, and stays when
   * it is quiet.
   */
  large: [number, number, number, number, number][];
  /** The row for the melody: where it starts, from strip to strip, how long, and three colors. */
  row: [number, number, number, number, number, number];
  /** Six scraps: where, how large, how they are turned, and their two colors. */
  scraps: [number, number, number, number, number, number][];
  /** Where the largest piece goes when it is quiet. */
  rest: [number, number];
}
/** The middle of the picture is 0, 0, and it is 1 high. */
const COMPOSITIONS: Composition[] = [
  {
    at: [0, -0.1],
    out: 94,
    color: PINK,
    deep: [
      [BLUE, -0.12],
      [RED, -0.3],
    ],
    large: [
      [2, 0.4, 0.5, GREEN, 1],
      [1, -0.62, 0.36, BLUE, 1],
      [1, 1.7, 0.3, RED, 1],
    ],
    row: [-0.37, 0.058, 0.17, RED, YELLOW, BLUE],
    scraps: [
      [0.2, 0.36, 1.2, 40, RED, BLUE],
      [0.27, 0.42, 0.8, 100, YELLOW, PINK],
      [0.13, 0.41, 0.8, 250, BLUE, YELLOW],
      [-0.8, 0.4, 1.0, 10, YELLOW, RED],
      [0.8, -0.4, 1.1, 80, WHITE, GREEN],
      [0.72, -0.43, 0.7, 160, GREEN, WHITE],
    ],
    rest: [0.3, -0.25],
  },
  {
    at: [-0.03, 0],
    out: 7,
    color: BLUE,
    deep: [
      [YELLOW, -0.3],
      [PINK, -0.62],
    ],
    large: [
      [0, 0.14, 0.6, RED, 1],
      [1, 0.54, 0.32, YELLOW, 1],
      [2, 1.7, 0.3, GREEN, 1],
    ],
    row: [-0.43, 0.056, 0.17, BLUE, PINK, GREEN],
    scraps: [
      [0.7, 0.34, 1.1, 10, BLUE, YELLOW],
      [0.77, 0.28, 0.9, 70, PINK, GREEN],
      [0.74, 0.4, 0.9, 200, GREEN, RED],
      [0.62, 0.41, 0.8, 130, YELLOW, BLUE],
      [-0.78, -0.38, 1.1, 30, WHITE, RED],
      [-0.7, -0.41, 0.8, 100, YELLOW, WHITE],
    ],
    rest: [-0.25, 0.06],
  },
  {
    at: [0.2, 0],
    out: 172,
    color: YELLOW,
    deep: [
      [PINK, -0.1],
      [GREEN, -0.42],
    ],
    large: [
      [5, -0.14, 0.62, BLUE, 1],
      [1, -0.62, 0.3, GREEN, 1],
      [6, 1.7, 0.3, RED, 1],
    ],
    row: [0.1, 0.056, 0.17, RED, RED, GREEN],
    scraps: [
      [-0.74, -0.38, 1.2, 40, BLUE, RED],
      [-0.66, -0.41, 0.8, 100, PINK, GREEN],
      [-0.7, -0.31, 0.8, 250, YELLOW, BLUE],
      [-0.78, 0.41, 0.9, 10, RED, YELLOW],
      [0.79, 0.41, 1.1, 80, WHITE, BLUE],
      [0.72, 0.44, 0.7, 160, RED, WHITE],
    ],
    rest: [0.42, 0.1],
  },
  {
    at: [0, 0.16],
    out: -97,
    color: RED,
    deep: [
      [YELLOW, -0.05],
      [BLUE, -0.24],
    ],
    large: [
      [3, -0.5, 0.56, BLUE, 1],
      [7, 0.62, 0.34, PINK, 1],
      [1, 1.7, 0.3, GREEN, 1],
    ],
    row: [-0.12, 0.06, 0.17, GREEN, YELLOW, RED],
    scraps: [
      [0.16, -0.4, 1.2, 40, YELLOW, BLUE],
      [0.23, -0.34, 0.8, 100, RED, PINK],
      [0.24, -0.43, 0.8, 250, BLUE, GREEN],
      [0.8, -0.41, 0.9, 10, PINK, RED],
      [-0.8, 0.4, 1.1, 80, WHITE, YELLOW],
      [-0.72, 0.43, 0.7, 160, BLUE, WHITE],
    ],
    rest: [-0.42, 0.34],
  },
  {
    at: [-0.14, -0.05],
    out: -34,
    color: GREEN,
    deep: [
      [PINK, -0.16],
      [YELLOW, -0.46],
    ],
    large: [
      [7, 0.05, 0.6, PINK, 1],
      [6, -0.44, 0.36, RED, 1],
      [6, 1.7, 0.3, BLUE, 1],
    ],
    row: [0.35, 0.052, 0.15, BLUE, YELLOW, RED],
    scraps: [
      [-0.74, -0.4, 1.2, 40, RED, BLUE],
      [-0.67, -0.33, 0.8, 100, BLUE, YELLOW],
      [-0.66, -0.43, 0.8, 250, YELLOW, GREEN],
      [0.8, -0.4, 0.9, 10, BLUE, PINK],
      [-0.8, 0.38, 1.1, 80, WHITE, RED],
      [-0.73, 0.42, 0.7, 160, YELLOW, WHITE],
    ],
    rest: [0.1, 0.36],
  },
  {
    at: [-0.22, 0],
    out: -8,
    color: WHITE,
    deep: [
      [YELLOW, 2.6],
      [PINK, -0.28],
    ],
    large: [
      [4, -0.1, 0.6, BLUE, -1],
      [1, -0.6, 0.3, RED, 1],
      [6, 1.7, 0.3, GREEN, 1],
    ],
    row: [0.17, 0.054, 0.17, RED, WHITE, GREEN],
    scraps: [
      [0.72, 0.36, 1.2, 40, GREEN, RED],
      [0.79, 0.29, 0.8, 100, RED, BLUE],
      [0.8, 0.41, 0.8, 250, BLUE, WHITE],
      [0.66, -0.42, 0.9, 10, RED, GREEN],
      [-0.8, 0.4, 1.1, 80, RED, PINK],
      [-0.73, 0.43, 0.7, 160, BLUE, YELLOW],
    ],
    rest: [-0.4, -0.08],
  },
];

// ── The shaders ──

/**
 * The sheets that Each sheet works out, for two compositions: the one that goes and the one that comes. Scraps are the
 * last.
 */
const LARGE = 3;
const STRIPS = 7;
const SCRAPS = 6;
const IN_ONE = 3 + LARGE + STRIPS;
const number = (it: number) => (Number.isInteger(it) ? `${it}.0` : `${Number(it.toFixed(4))}`);
const list = (type: string, many: number[][]) =>
  `array<${type}, ${many.length}` +
  `>(${many.map((it) => (it.length === 1 ? number(it[0]) : `${type}(${it.map(number).join(', ')})`)).join(', ')}` +
  ')';

/** The six papers, as light. */
const PAPERS = `const PAPER = array<vec3f, 6>(vec3f(0.922, 0.863, 0.745), vec3f(0.017, 0.058, 0.462),
  vec3f(0.807, 0.056, 0.024), vec3f(0.930, 0.485, 0.027), vec3f(0.905, 0.402, 0.503), vec3f(0.005, 0.145, 0.078));
fn seen(c: vec3f) -> vec3f { return pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)); }`;

const NUMBERS = (row: number, about: string, most: number[]) => `// ${about}
// They are drawn as strips of paper. The numbers themselves are in the first pixels, under the ones from A, for Each
// sheet to read.
${PAPERS}
fn color(uv: vec2f) -> vec4f {
  let at = vec2i(uv * size);
  if (at.x < 4 && at.y == ${row}) { return vec4f(vec4f(x, y, z, w)[at.x], 0.0, 0.0, 1.0); }
  if (at.x < 4 && at.y < ${row}) { return textureLoad(image_a, at, 0); }
  let line = uv.y * 4.6 - 0.3; let i = clamp(i32(floor(line)), 0, 3);
  let part = vec4f(x, y, z, w)[i] / vec4f(${most.map(number).join(', ')})[i];
  let on = abs(line - f32(i) - 0.5) < 0.36 && uv.x > 0.06 && uv.x < 0.08 + 0.84 * clamp(part, 0.0, 1.0);
  return vec4f(seen(PAPER[select(0, i + 1, on)]), 1.0);
}`;

/** How a piece lies in its part of Outlines: 4 across and 2 down. */
const TILE = `fn in_tile(q: vec2f) -> vec2f { return vec2f(q.x / 1.28 + 0.5, (q.y + 0.09) / 1.28); }`;

const OUTLINES = `// The large pieces, as they are cut. Alpha says how far each place is from the cut: less than 0
// inside.
${PAPERS}
var<private> q: vec2f; var<private> near: f32; var<private> inside: bool;
/** One snip, from p to c. */
fn snip(p: vec2f, c: vec2f) {
  let e = c - p; let o = q - p; let d = o - e * clamp(dot(o, e) / dot(e, e), 0.0, 1.0);
  near = min(near, dot(d, d)); if ((p.y > q.y) != (c.y > q.y) && q.x < (c.x - p.x) * (q.y - p.y) / (c.y - p.y) + p.x) {
    inside = !inside; }
}
${PIECES.map(
  (it, i) =>
    `fn piece_${i}() {\n${cut(it, 71 + 13 * i)
      .map((c, k, all) => {
        const p = all[(k + all.length - 1) % all.length];
        return `  snip(vec2f(${p.map(number).join(', ')}), vec2f(${c.map(number).join(', ')}));`;
      })
      .join('\n')}\n}`,
).join('\n')}
fn color(uv: vec2f) -> vec4f {
  let tile = floor(uv * vec2f(4.0, 2.0)); let which = i32(tile.x + 4.0 * tile.y); let f = fract(uv * vec2f(4.0, 2.0));
  q = vec2f((f.x - 0.5) * 1.28, f.y * 1.28 - 0.09); near = 9.0; inside = false;
  switch which { ${PIECES.map((_, i) => `case ${i}: { piece_${i}(); }`).join(' ')} default: {} }
  return vec4f(seen(PAPER[select(0, 1 + which % 5, inside)]), sqrt(near) * select(1.0, -1.0, inside));
}`;

const four = (it: number[]) => `vec4f(${it.map(number).join(', ')})`;
const pageOf = (it: (typeof COMPOSITIONS)[number]) =>
  `Page(vec2f(${it.at.map(number).join(', ')}), ${number((it.out * Math.PI) / 180)}, ${number(it.color)}, ` +
  `${four(it.deep.flat())}, ${four([...it.row.slice(0, 3), 0])}, ${four([...it.row.slice(3), 0])}, ` +
  `vec2f(${it.rest.map(number).join(', ')}))`;

const EACH = `// Where each sheet is in this frame. Each has a column, and what is in it from the top is:
// 0: a place on the line that it hangs on, and which way that line runs. 1: its size, how much of its width is seen
// (less than 0 when it is turned over), how much it narrows, its height.
// 2: how much higher it is at its far end, its outline (0 to 7, 8 a strip, 9 a scrap, 10 the sheet, 11 a deep one), its
// color, whether it is there.
// 3 and 4: the hole it leaves, as in 0, and its size (a strip's is its length), whether it is mirrored (for a strip,
// how slanted its end is), and its outline.
// 5: a circle around all that it covers or shades, with nothing in it when it isn't there.
// All of this is in the last rows of pixels. Above it are the cut pieces from b, in the colors that they have now, and
// pale when they aren't used.
// a has the numbers from the music.
${PAPERS}
struct Page { at: vec2f, out: f32, color: f32, deep: vec4f, row: vec4f, tones: vec4f, rest: vec2f }
const PAGES = array<Page,
  ${COMPOSITIONS.length}>(${COMPOSITIONS.map(pageOf).join(', ')});
const LARGE = ${list(
  'vec4f',
  COMPOSITIONS.flatMap((it) => it.large.map(([a, b, c, d, e]) => [a, b, c * e, d])),
)};
const SCRAPS = ${list(
  'vec4f',
  COMPOSITIONS.flatMap((it) => it.scraps.map(([a, b, c, d]) => [a, b, c, (d * Math.PI) / 180])),
)};
const TONES = ${list(
  'vec2f',
  COMPOSITIONS.flatMap((it) => it.scraps.map((s) => [s[4], s[5]])),
)};
const SHADE = vec2f(0.62, 0.78); const MANY = ${COMPOSITIONS.length}; const TALL = 0.085; const PI = 3.14159265;
fn given_(row: i32, i: i32) -> f32 { return textureLoad(image_a, vec2i(i, row), 0).r; }
fn chance(i: f32) -> f32 { return fract(sin(i * 91.7 + 3.1) * 4375.85); }
fn part(t: f32, start: f32, long: f32) -> f32 { return clamp((t - start) / long, 0.0, 1.0); }
/** Quick off the ground, a little too far, and back. */
fn lands(t: f32) -> f32 { let u = t - 1.0; return 1.0 + 2.2 * u * u * u + 1.2 * u * u; }
fn eases(t: f32) -> f32 { return t * t * (3.0 - 2.0 * t); }
fn color(uv: vec2f) -> vec4f {
  let cell = vec2i(uv * size); let i = cell.x; let r = i32(size.y) - 1 - cell.y;
  if (i >= ${2 * IN_ONE + SCRAPS} || r > 5) {
    let cut = textureLoad(image_b, cell, 0); if (cut.a > 0.0) { return cut; }
    let tile = floor(uv * vec2f(4.0, 2.0)); let page = i32(given_(0, 0) + 0.5) % MANY;
    var tone = vec3f(0.70, 0.64, 0.54);
    for (var k = 0; k < ${LARGE}; k++) { let own = LARGE[page * ${LARGE} + k];
      if (abs(own.y) < 1.0 && i32(own.x) == i32(tile.x + 4.0 * tile.y)) { tone = PAPER[i32(own.w)]; } }
    return vec4f(seen(tone), cut.a);
  }
  let which = i32(given_(0, 0) + 0.5) % MANY; let come = given_(0, 1); let quiet = given_(0, 2);
  let bass = given_(0, 3);
  let kick = given_(1, 0); let flips = given_(1, 1); let flip = given_(1, 2); let sway = given_(1, 3);
  let hand = vec2f(given_(2, 0), given_(2, 1)); let touch = given_(2, 2);

  if (i >= ${2 * IN_ONE}) {
    // A scrap goes to its next place in a hop, and turns over with the hi-hats, every other one at a time.
    let k = i - ${2 * IN_ONE}; let f = f32(k); let old = SCRAPS[((which + MANY - 1) % MANY) * ${SCRAPS} + k];
    let new_ = SCRAPS[which * ${SCRAPS} + k];
    let go = eases(part(come, 0.12 + 0.09 * f, 0.3)); var at = mix(old.xy, new_.xy, go);
    var high = 0.010 + 0.25 * sin(PI * go);
    let turned = flips - f % 2.0; let whole = floor((turned + 1.0) / 2.0);
    let now = select(0.0, 1.0 - eases(flip), abs(turned - 2.0 * floor(turned / 2.0) - 1.0) < 0.5);
    let angle = PI * (whole - now); high += 0.09 * abs(sin(angle)) + kick * (0.05 + 0.07 * chance(f));
    let tones = TONES[select(which, (which + MANY - 1) % MANY, go < 0.5) * ${SCRAPS} + k];
    at += quiet * select(normalize(at + vec2f(0.01)) * 1.3, vec2f(0.0), k < 2);
    let away = at - hand; let near = touch * exp(-dot(away, away) / 0.02); at += normalize(away + 1e-4) * near * 0.12;
    high += near * 0.1;
    let way = mix(old.w, new_.w, go) + 0.5 * kick * (chance(f + 4.0) - 0.5); let c = cos(angle);
    if (r == 0) { return vec4f(at, cos(way), sin(way)); }
    if (r == 1) {
      return vec4f(0.066 * mix(old.z, new_.z, go) * (1.0 + high * 0.8), select(-1.0, 1.0, c >= 0.0) * max(abs(c), 0.03),
      0.0, high); }
    if (r == 2) { return vec4f(0.6 * sin(angle), 9.0, select(tones.y, tones.x, c >= 0.0), 1.0); }
    if (r == 5) { return vec4f(at + SHADE * high * 0.5, 0.066 * 2.0 + high * 2.05, 1.0); }
    return vec4f(f, 0.0, 0.0, 0.0);
  }

  let comes = i >= ${IN_ONE}; let k = i % ${IN_ONE}; let f = f32(k);
  let index = select((which + MANY - 1) % MANY, which, comes); let page = PAGES[index];
  // The old sheet closes its holes and slides out, and the new one slides in and opens.
  let slide = select(eases(part(come, 0.26, 0.26)), 1.0 - lands(part(come, 0.22, 0.26)), comes);
  let is_there = select(1.0 - step(0.999, come), 1.0, comes) * step(slide, 0.999);
  let lean = page.out + 0.02 * sin(sway) + 0.05 * (bass - 0.3) * select(-1.0, 1.0, index % 2 == 0);
  let out = vec2f(cos(lean), sin(lean)); let along = vec2f(-out.y, out.x);
  let edge = page.at - out * (slide * 1.75);
  // What comes flies in above what goes, and lands.
  let above = select(0.0, 0.1 * (1.0 - eases(part(come, 0.42, 0.14))), comes);
  let high = TALL + kick * 0.11 + 0.05 * sin(PI * slide) + above;

  if (k < 3) {
    // The two deep sheets, and the one with the holes.
    let late = f32(2 - k); let gone = select(slide, eases(part(come, 0.26 + 0.04 * late, 0.26)), !comes && k < 2);
    var at = page.at - out * (1.75 * (gone * (1.0 + 0.1 * late)) + quiet * (1.75 + 0.3 * late));
    if (k < 2) { at += out * (page.deep[2 * k + 1] + 0.04 * bass); }
    if (r == 0) { return vec4f(at, along); }
    if (r == 1) { return vec4f(1.0, 1.0, 0.0, select(0.022 + 0.026 * f + kick * 0.02 * f + above, high, k == 2)); }
    if (r == 2) {
      return vec4f(0.0, select(11.0, 10.0, k == 2), select(page.deep[min(2 * k, 2)], page.color, k == 2), is_there
      * step(quiet, 0.97)); }
    if (r == 5) { return vec4f(0.0, 0.0, is_there * step(quiet, 0.97) * 9.0, 0.0); }
    return vec4f(f + 3.0 * f32(index), 0.0, 0.0, 0.0);
  }

  // A piece, which hangs on the edge.
  let is_large = k < ${3 + LARGE}; let j = k - 3; let s = k - ${3 + LARGE};
  let own = LARGE[index * ${LARGE} + min(j, ${LARGE - 1})];
  let turn_ = select(f32(${LARGE} + s), f32(j), is_large);
  let open = select(1.0 - eases(part(come, 0.035 * (${LARGE + STRIPS}.0 - turn_) * 0.5, 0.14)),
    lands(part(come, 0.43 + 0.038 * turn_, 0.20)), comes);
  let note = given_(3 + s / 4, s % 4);
  var place = own.y; var size_ = abs(own.z); var tone = own.w;
  if (!is_large) { place = page.row.x + f32(s) * page.row.y; size_ = page.row.z * (0.45 + 1.75 * note);
    tone = page.tones[i32(chance(f32(s) + 7.0 * f32(index)) * 2.99)]; if (s % 2 == 0) { tone = page.tones.x; } }
  var at = edge + along * place; var way = along;
  if (r == 3) { return vec4f(at - out * quiet * 1.75, along); }
  if (r == 4) {
    return vec4f(size_, select(1.8 * chance(f + 5.0 * f32(index)) - 0.9, sign(own.z), is_large),
    select(8.0, own.x, is_large), 0.0); }
  // The bass swells the largest, and makes it lean.
  if (j == 0) { size_ *= 1.0 + 0.17 * bass; let l = 0.13 * (bass - 0.25);
    way = way * cos(l) + vec2f(-way.y, way.x) * sin(l); }
  let far = vec2f(way.y, -way.x);
  // When it is quiet, the largest is alone, and all others have left.
  var floor_ = high;
  if (j == 0) { at = mix(at, page.rest - out * (slide * 1.75), quiet);
    floor_ = mix(high, 0.02 + kick * 0.05, quiet * quiet); } else {
    at += (out * (0.6 + 0.5 * chance(f)) + along * sign(place) * 1.0) * quiet * 1.5; }
  // The hand lifts what it is under, and pushes it away.
  let middle = at + far * size_ * 0.5; let away = middle - hand;
  let near = touch * exp(-dot(away, away) / (0.02 + size_ * size_ * 0.3));
  at += normalize(away + 1e-4) * near * 0.09;
  let lift = 0.05 + kick * (0.56 + 0.3 * chance(f + 2.0)) + near * 0.75 + 0.03 * sin(sway * 2.0 + f);
  let angle = open * (PI - lift); let c = -cos(angle);
  if (r == 0) { return vec4f(at, way); }
  if (r == 1) {
    return vec4f(size_ * (1.0 + kick * 0.05), select(-1.0, 1.0, c >= 0.0) * max(abs(c), 0.02), 0.55 * sin(angle), floor_
    + 0.004); }
  if (r == 5) {
    // With its shadow, which falls farther the higher the sheet is.
    let top = floor_ + size_ * max(sin(angle), 0.0) * 1.05; let here = at + far * size_ * 0.5 * c;
    return vec4f(here + SHADE * top * 0.5, (size_ * select(0.82, 0.52, !is_large) + 0.03 + top * 2.05) * is_there, 0.0);
  }
  return vec4f(sin(angle), select(8.0, own.x, is_large), select(page.color, tone, c >= 0.0), is_there
    * step(abs(at.x), 1.9) * step(abs(at.y), 1.6));
}`;

/** One layer of the picture: the sheets from `old` on lie on the ones from a, and then those from `now` on. */
const LAYER = (about: string, old: number, now: number, many: number) => `// ${about}
// Each one first drops its shadow on what is there, farther away and softer the higher it is, and then covers it.
// a is the picture so far, and its alpha says how high it lies. b has the cut pieces, and where each sheet is.
const LIGHT = vec2f(0.62, 0.78);
${PAPERS}
${TILE}
fn row(i: i32, r: i32) -> vec4f { return textureLoad(image_b, vec2i(i, i32(size.y) - 1 - r), 0); }
fn chance(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z); }
fn cloud(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2f(1.0, 0.0)), u.x),
    mix(chance(i + vec2f(0.0, 1.0)), chance(i + 1.0), u.x), u.y);
}
/** How far q is from the cut of a piece: along the edge, and out of it. */
fn piece(kind: i32, q: vec2f) -> f32 {
  let inside = clamp(q, vec2f(-0.63, -0.085), vec2f(0.63, 1.17));
  let t = (in_tile(inside) + vec2f(f32(kind % 4), f32(kind / 4))) / vec2f(4.0, 2.0);
  return b(t).a + length(q - inside);
}
const THIN = 0.0185;
/** The same in the picture, for a piece of this size. A strip is a tongue, which is as wide for each length. */
fn sized(kind: i32, q: vec2f, size_: f32, across: f32) -> f32 {
  if (kind == 8) { let t = clamp(q.y / size_, 0.0, 1.0);
    return max(max(abs(q.x) - THIN * (1.12 - 0.5 * abs(across) * t), q.y - size_ + 1.5 * across * q.x), -q.y); }
  return piece(kind, vec2f(q.x * across, q.y) / size_) * size_;
}
struct Sheet { place: vec4f, form: vec4f, look: vec4f }
fn local(p: vec2f, place: vec4f) -> vec2f { let o = p - place.xy;
  return vec2f(dot(o, place.zw), dot(o, vec2f(place.w, -place.z))); }
/** How far p is from the cut of a sheet. What is farther than reach doesn't matter. */
fn far(i: i32, it: Sheet, p: vec2f, reach: f32) -> f32 {
  let kind = i32(it.look.y + 0.5); var q = local(p, it.place);
  if (kind == 9) {
    // No two scraps are alike.
    let n = f32(i % 6); let u = vec2f(q.x / abs(it.form.y), q.y) / it.form.x; let turn = 2.1 + 0.5 * sin(n * 2.3);
    var d = dot(u, vec2f(0.0, 1.0)) - 0.5 - 0.15 * sin(n); d = max(d, dot(u, vec2f(cos(turn), -sin(turn))) - 0.42);
    d = max(d, dot(u, vec2f(-cos(turn + 0.3), -sin(turn + 0.3))) - 0.4 - 0.2 * sin(n * 5.0));
    d = max(d, length(u) - 0.85 - 0.15 * cos(n * 3.0));
    return d * it.form.x * max(abs(it.form.y), 0.35);
  }
  if (kind == 11) { let n = row(i, 3).x;
    return (q.y - 0.10 * sin(q.x * 4.3 + n * 2.1) - 0.045 * sin(q.x * 8.7 + n * 4.0)) * 0.85; }
  if (kind == 10) {
    var d = q.y + 0.0008 * sin(q.x * 31.0) + 0.0004 * sin(q.x * 73.0 + 1.0);
    // Holes don't matter outside of the sheet, nor deep inside of it.
    if (d > reach || q.y < -1.0) { return d; }
    for (var k = 0; k < ${LARGE + STRIPS}; k++) {
      let line = row(i + 1 + k, 3); var h = local(p, line); if (k >= ${LARGE} && abs(h.x) > THIN + reach) { continue; }
      let hole = row(i + 1 + k, 4); if (abs(h.x) > hole.x * 0.6 + THIN + reach || -h.y > hole.x * 1.1 + reach) {
        continue; }
      h.y = max(-h.y, 0.012); d = max(d, -sized(i32(hole.z + 0.5), h, hole.x, hole.y));
    }
    return d;
  }
  let k = it.form.y; q.y = q.y / k; q.x = q.x / max(1.0 + it.form.z * q.y, 0.4);
  // Turned all the way in, it lies in its hole, on the other side of the edge.
  let d = sized(kind, q, it.form.x, row(i, 4).y);
  return d * mix(max(abs(k), 0.12), 1.0, step(0.9, abs(k)));
}
var<private> has_edge: bool;
/** The paper at one place, as it is seen. An edge is as soft as wide says. */
fn paper(before: vec4f, p: vec2f, wide: f32) -> vec4f {
  var c = pow(before.rgb, vec3f(2.2)); var z = (before.a - 1.0) / 8.0; var on = p;
  var seed = ${old === 0 ? '0.0' : '-1.0'};
  for (var n = 0; n < ${now === old ? many : 2 * many}; n++) {
    let i = select(${now} + n - ${many}, ${old} + n, n < ${many});${
      now === old
        ? ''
        : `
    // Once a change is over, the old ones are gone.
    if (n == 0 && row(2, 5).z < 0.01) { n = ${many - 1}; continue; }`
    }
    let round_it = row(i, 5); let off = p - round_it.xy; if (dot(off, off) >= round_it.z * round_it.z) { continue; }
    let it = Sheet(row(i, 0), row(i, 1), row(i, 2)); let look = it.look; let kind = i32(look.y + 0.5);
    let q = local(p, it.place);
    let u = clamp(q.y / it.form.y, select(0.0, -1.0, kind == 9) * it.form.x, it.form.x * 1.1);
    let high = it.form.w + select(0.0, z, kind == 9) + max(select(u * look.x, 0.0, kind >= 10), -0.01);
    // What goes is under what comes.
    if (i < ${IN_ONE} && high + 0.012 < z) { continue; }
    let gap = max(high - z, 0.0015);
    // One soft shadow away from the lamp, and a softer one from the light of the room.
    let soft = 0.0012 + gap * 0.62; let there = far(i, it, p - LIGHT * gap, soft);
    let round_ = 0.004 + gap * 1.5; let here = far(i, it, p, round_);
    let shade = 0.46 / (1.0 + 3.0 * max(gap - 0.09, 0.0)) * (1.0 - smoothstep(-soft, soft, there)) + 0.09
      / (1.0 + 5.0 * max(gap - 0.09, 0.0)) * (1.0 - smoothstep(-round_, round_, here));
    c *= 1.0 - shade * vec3f(0.84, 0.97, 0.95);
    let covers = clamp(0.5 - here / wide, 0.0, 1.0); if (abs(here) < 2.5 / size.y) { has_edge = true; }
    if (covers > 0.0) {
      let tilt = 1.0 - 0.10 * abs(look.x) * step(f32(kind), 9.5);
      c = mix(c, PAPER[i32(look.z + 0.5)] * tilt, covers); if (covers > 0.5) { z = high; on = q; seed = f32(i) * 7.3; }
    }
  }
  // The grain goes along with the sheet.
  if (seed > -0.5) {
    let g = on * 1080.0 + seed * 31.0;
    c *= 1.0 + 0.050 * (chance(floor(g)) - 0.5) + 0.055 * (cloud(g * 0.30) - 0.5) + 0.030
      * (cloud(vec2f(g.x * 0.5 + g.y * 0.3, g.y * 0.12 - g.x * 0.07)) - 0.5) + 0.030
      * (cloud(vec2f(g.x * 0.12 - g.y * 0.08, g.y * 0.45 + g.x * 0.2) + 40.0) - 0.5) + 0.040 * (cloud(g * 0.03) - 0.5);
  }
  return vec4f(seen(c), 1.0 + 8.0 * z);
}
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0); let pixel = 1.0 / size.y;
  let before = ${old === 0 ? 'vec4f(seen(PAPER[0]), 1.0)' : 'textureLoad(image_a, vec2i(uv * size), 0)'};
  has_edge = false; let once = paper(before, p, pixel); if (!has_edge) { return once; }
  // Where a cut runs through, eight places in the pixel make it smooth, and the shadows that end there too.
  var sum = vec4f(0.0);
  for (var i = 0; i < 8; i++) {
    sum += paper(before, p + (vec2f((f32(i) + 0.5) / 8.0, fract(f32(i) * 0.375 + 0.0625)) - 0.5) * pixel * 1.25, pixel
    * 0.4); }
  return sum / 8.0;
}`;

// ── The graph ──

// Larger than most, as the cuts are the sharpest thing in it, and a stretched picture shows steps there.
let flow: Flow = { ...emptyFlow('Paper'), length: LENGTH, width: 2880, height: 1620 };
type Ref = number | [number, number];
const wireOf = (it: Ref) => (typeof it === 'number' ? { node: it, output: 0 } : { node: it[0], output: it[1] });
function wire(it: Ref, to: number, input: number) {
  if (!canConnect(edits.byId(flow), wireOf(it), to, input))
    throw new Error(`${JSON.stringify(it)} doesn't fit into input ${input} of ${to}.`);
  flow = edits.connect(flow, wireOf(it), to, input);
}
function add(
  kind: string,
  name: string,
  settings: Record<string, SettingValue | string> = {},
  inputs: (Ref | null)[] = [],
) {
  const known = KINDS.get(kind)!;
  const [next, id] = edits.add(flow, kind, 0, 0);
  flow = edits.change(next, id, { name });
  for (const [key, value] of Object.entries(settings)) {
    const it = known.settings.find((s) => s.key === key);
    if (!it) throw new Error(`${kind} has no ${key}.`);
    flow = edits.set(flow, id, key, it.kind === 'choice' ? it.options.indexOf(value as string) : value);
  }
  inputs.forEach((it, i) => it !== null && wire(it, id, i));
  return id;
}
const drive = (to: number, key: string, it: Ref, channel: number, amount = 1) => {
  flow = edits.drive(flow, to, { key, part: 0, from: wireOf(it), channel, amount });
};
const none = { x: 0, y: 0, z: 0, w: 0 };

const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });

const RANGE = 'From lowest to highest';

// The kick throws all sheets up. The bass has the same pitch, but never comes near the top of the range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const jump = add('envelope', 'Jump', { rise: 0.06, fall: 0.32, curve: 1.3 }, [kick]);

// Quiet is when the next kick is much later than kicks usually are in this music. Music that never had any keeps its
// whole composition.
const kicks = add('count', 'Kicks so far', { until: 0, step: 1 }, [kick]);
const since = add('timer', 'Since the last kick', { seconds: 30, curve: 'Straight' }, [kick]);
const justNow = add('delay', 'A moment ago', { seconds: 0.05 }, [since]);
const usual = add('hold', 'How long it was between two', {}, [justNow, kick]);
const late = add('formula', 'Later than usual', { code: 'x = smoothstep(0, 0.5, 30 * (a - 1.6 * b) - 0.6)' }, [
  since,
  usual,
]);
const lately = add('formula', 'Drums not long ago', { code: 'x = clamp(a - 2, 0, 1) * (1 - smoothstep(0.85, 1, b))' }, [
  kicks,
  since,
]);
const quiet = add('formula', 'Quiet', { code: 'x = a * b' }, [late, lately]);
const spread = add('smooth', 'Spread out', { rise: 0.7, fall: 0.09 }, [quiet]);

// The bass swells the largest pieces.
const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const swell = add('smooth', 'Swell', { rise: 0.05, fall: 0.25 }, [lowRange]);

// A new harmony brings the next composition. The notes of the last moment are held against those of the last seconds,
// each by how loud the strongest is, so the level of the music doesn't matter.
const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 1100, gain: 2, fall: 0.3 }, [music]);
const pitchesSlow = add('smooth', 'Pitches, slower', { rise: 0.4, fall: 1.5 }, [pitches]);
const top = add('channels', 'Strongest pitch', { how: 'Largest', first: 1, count: 24 }, [pitchesSlow]);
const every = (many: number, line: (i: number) => string) => Array.from({ length: many }, (_, i) => line(i + 1));
const notes = add('formula', 'Notes', { code: every(24, (i) => `n${i} = a${i} / max(b, 0.02)`).join('\n') }, [
  pitches,
  top,
]);
const nowNotes = add('smooth', 'Notes now', { rise: 0.8, fall: 0.8 }, [notes]);
const lateNotes = add('smooth', 'Notes of the last seconds', { rise: 2.5, fall: 2.5 }, [notes]);
const turning = add(
  'formula',
  'How different they are',
  { code: `x = (${every(24, (i) => `abs(a${i} - b${i})`).join(' + ')}) / 6` },
  [nowNotes, lateNotes],
);
const changes = add('beat', 'New harmony', { jump: 1.3, gap: 3, floor: 0.1 }, [turning]);
// Without one for a while, the sheets go on by themselves.
const harmonies = add('count', 'Harmonies so far', { until: 0, step: 1 }, [changes]);
const waited = add('timer', 'Since the last harmony', { seconds: 13, curve: 'Straight' }, [changes]);
const patience = add(
  'formula',
  'Every 12.8 seconds',
  { code: 'x = step(0.5, fract(t / 12.8)) * max(step(0.999, b), 1 - min(1, a))' },
  [harmonies, waited],
);
const alone = add('logic', 'By themselves', { test: 'A is more than B', b: 0.5 }, [patience]);
const next = add('either', 'Next composition', {}, [
  [changes, 0],
  [alone, 1],
]);
const turns = add('count', 'Compositions so far', { until: 0, step: 1 }, [next]);
const travel = add('timer', 'The next one comes', { seconds: 2.3, curve: 'Straight' }, [next]);
const which = add(
  'formula',
  'Which composition',
  { code: `kind = a - ${COMPOSITIONS.length} * floor(a / ${COMPOSITIONS.length})\ncome = max(b, 1 - min(1, a))` },
  [turns, travel],
);

// The hi-hats turn scraps over, every other one at a time.
const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissRange = add('overTime', 'Hi-hats, 0 to 1', { how: RANGE, seconds: 12 }, [hiss]);
const hat = add('beat', 'Hi-hat', { jump: 1.2, gap: 0.09, floor: 0.2 }, [hissRange]);
const flips = add('count', 'Which scraps', { until: 12, step: 1 }, [hat]);
const flip = add('timer', 'Turning over', { seconds: 0.18, curve: 'Straight' }, [hat]);

// Each strip has its own pitch, and is as long as that is loud, next to the loudest note of the last seconds.
const melody = add('spectrum', 'Melody', { bands: 7, low: 440, high: 1500, gain: 2, fall: 0.1 }, [music]);
const loudest = add('channels', 'Loudest note', { how: 'Largest', first: 1, count: 7 }, [melody]);
const level = add('overTime', 'Loudest note lately', { how: 'Highest', seconds: 4 }, [loudest]);
const steps_ = add(
  'formula',
  'How far each steps out',
  { code: every(7, (i) => `n${i} = pow(min(1, a${i} / max(b, 0.02)), 1.6)`).join('\n') },
  [melody, level],
);
const strips = add('spring', 'Strips', { speed: 5, bounce: 0.35 }, [steps_]);

const sway = add('formula', 'Sway', { code: 'x = 6.2831853 * fract(t / 12.8)' });
const mouse = add('mouse', 'Mouse');
const under = add(
  'formula',
  'Under the hand',
  { code: 'x = a * 0.8889\ny = -a2 * 0.5\ntouch = min(1, (abs(a) + abs(a2)) * 1000)' },
  [mouse],
);
const hand = add('spring', 'Hand', { speed: 2.4, bounce: 0.45 }, [under]);

/** Which numbers go into the picture, and where they come from. */
const GOES: { name: string; about: string; most: number[]; from: [Ref, number][] }[] = [
  {
    name: 'Composition',
    about: 'x is which composition, y how far it has come, z how quiet it is, and w the bass.',
    most: [COMPOSITIONS.length, 1, 1, 1],
    from: [
      [which, 0],
      [which, 1],
      [spread, 0],
      [swell, 0],
    ],
  },
  {
    name: 'Kick and hi-hats',
    about: 'x is the kick, y counts the hi-hats, z is how far the last one is, and w a slow sway.',
    most: [1, 12, 1, 6.2831853],
    from: [
      [jump, 0],
      [flips, 0],
      [flip, 0],
      [sway, 0],
    ],
  },
  {
    name: 'Hand on the paper',
    about: 'x and y are where the hand is, and z whether it touches.',
    most: [0.8889, 0.5, 1, 1],
    from: [
      [hand, 0],
      [hand, 1],
      [hand, 2],
    ],
  },
  {
    name: 'Melody, low',
    about: 'The first four strips.',
    most: [1, 1, 1, 1],
    from: [0, 1, 2, 3].map((i) => [strips, i]),
  },
  {
    name: 'Melody, high',
    about: 'The last three strips.',
    most: [1, 1, 1, 1],
    from: [4, 5, 6].map((i) => [strips, i]),
  },
];
let numbers: number | null = null;
GOES.forEach((it, row) => {
  const id: number = add('shader', it.name, { code: NUMBERS(row, it.about, it.most), ...none }, [numbers]);
  it.from.forEach(([signal, channel], i) => drive(id, 'xyzw'[i], signal, channel));
  numbers = id;
});

const pieces = add('shader', 'Cut pieces', { code: OUTLINES, ...none });
const each = add('shader', 'Where each one is', { code: EACH, ...none }, [numbers, pieces]);
// The picture is laid from the lowest to the highest.
const sheets = add(
  'shader',
  'Sheets with holes',
  { code: LAYER('The large sheet with its holes, and the two that lie deep below it.', 0, IN_ONE, 3), ...none },
  [null, each],
);
const large = add(
  'shader',
  'Large pieces',
  { code: LAYER('The large pieces, which hang on the edge of the sheet.', 3, IN_ONE + 3, LARGE), ...none },
  [sheets, each],
);
const row = add(
  'shader',
  'Strips for the melody',
  { code: LAYER('The strips that step out with the melody.', 3 + LARGE, IN_ONE + 3 + LARGE, STRIPS), ...none },
  [large, each],
);
const picture = add(
  'shader',
  'Scraps for the hi-hats',
  { code: LAYER('The scraps that turn over with the hi-hats.', 2 * IN_ONE, 2 * IN_ONE, SCRAPS), ...none },
  [row, each],
);
add('screen', 'Screen', {}, [picture]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [picture, music]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync('public/examples/paper.yggf', `${JSON.stringify(flow, null, 1)}\n`);
