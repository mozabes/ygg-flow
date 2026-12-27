/**
 * Writes "Whorl": an endless fall through a carved space that contains itself, from one point into another. Run it with
 * `node --experimental-strip-types scripts/whorl.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

/** The whole space repeats after this much falling. It is six whole turns, so the pattern meets itself there. */
const LOOP = 37.6991118;

/** Sixteen numbers beside each other in one image, as a shader has room for only four. */
const NUMBERS = (
  column: number,
) => `// Puts four numbers into column ${column + 1} of 4, beside those that came in, for Memory and Carving to read.
fn color(uv: vec2f) -> vec4f { if (i32(uv.x * 4.0) == ${column}) { return vec4f(x, y, z, w); } return a(uv); }`;

const READ = `fn number(i: i32) -> f32 { return b(vec2f((f32(i / 4) + 0.5) / 4.0, 0.5))[i % 4]; }
const TURN = 6.2831853; const LOOP = ${LOOP};
`;

/** Dark, face, second face and inlay, in sRGB. Each round of the song has two that take turns. */
const COLORS = [
  ['1f2a6e', 'c8452a', 'cdb889'],
  ['641a2c', '1f8f8a', 'dc9a32'],
  ['1c6b58', 'e2688a', 'dcbb5c'],
  ['c4912a', '43285f', '9cc4ae'],
  ['7c2444', '4a72b8', 'e0a283'],
  ['1c5478', 'cf7026', 'aebfa6'],
  ['3f2458', '93a53a', 'dd7a5e'],
  ['b04a2c', '1c5c62', 'd8b67c'],
];
const linear = (hex: string) =>
  [0, 2, 4].map((i) => ((parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2).toFixed(4)).join(', ');

const MEMORY = `// What the stream is made of. Across is a place in the stream, and what is written there travels with
// it.
// The rows are the pattern, and then its three colors. a is the memory before, and b the numbers.
// x, y and z are the pattern that the notes chose, and w is which colors are next.
${READ}
const COLORS = array<vec3f, ${COLORS.length * 3}>(${COLORS.flat()
  .map((it) => `vec3f(${linear(it)})`)
  .join(', ')});
fn chance(i: f32) -> f32 { return fract(sin(i * 91.17 + 3.1) * 43758.5453); }
fn made(row: i32, pattern: vec3f, which: f32) -> vec4f {
  if (row == 0) { return vec4f(pattern, 1.0); }
  return vec4f(COLORS[(i32(round(which)) % ${COLORS.length}) * 3 + row - 1], 1.0);
}
fn color(uv: vec2f) -> vec4f {
  let row = i32(uv.y * 4.0); let before = a(uv);
  // Feedback takes this little away each time, and here it has to stay.
  let kept = before + 0.0008;
  // Before the first note, it is as if some harmonies had passed.
  if (before.a < 0.5) { let part = floor(uv.x * 9.0);
    return made(row, vec3f(chance(part), chance(part + 7.0), chance(part + 13.0)), part % 2.0); }
  let fallen = (number(0) + number(1)) / 32.0; var place = uv.x * LOOP + fallen;
  place -= LOOP * floor(place / LOOP + 0.5);
  if (place < number(11)) { return made(row, vec3f(x, y, z), w); }
  return kept;
}`;

const SOFTER = `// The same, but one pattern becomes the other over a stretch of the stream, as an arch can't have a
// step in it. The colors change from one petal to the next.
fn color(uv: vec2f) -> vec4f {
  if (uv.y > 0.25) { return a(uv); }
  var sum = vec4f(0.0); var all = 0.0; let texel = floor(uv.x * size.x);
  // Each look-up lies between two pixels.
  for (var i = -20; i <= 20; i++) { let o = f32(i) * max(2.0, round(size.x * 0.0012));
    let part = 1.0 + cos(f32(i) * 0.1495); sum += a(vec2f(fract((texel + 1.0 + o) / size.x), 0.125)) * part;
    all += part; }
  return sum / all;
}`;

const CARVING = `// For each pixel: where in the stream it is, how the stream is carved there, and how light falls on
// that.
// a is the memory, with the pattern and the colors of each part of the stream. b is the numbers.
// x and y are one of the two points, and z and w are the other one.
${READ}
fn times(p: vec2f, q: vec2f) -> vec2f { return vec2f(p.x * q.x - p.y * q.y, p.x * q.y + p.y * q.x); }
fn over(p: vec2f, q: vec2f) -> vec2f {
  return vec2f(p.x * q.x + p.y * q.y, p.y * q.x - p.x * q.y) / max(dot(q, q), 1e-12); }
fn chance(i: f32) -> f32 { return fract(sin(i * 57.31 + 1.7) * 43758.5453); }
var<private> fallen: f32; var<private> turned: f32; var<private> twist: f32; var<private> bend: f32;
var<private> hats: f32; var<private> calm: f32;
var<private> pattern: vec3f; var<private> fine: vec4f;

// How high it is, how far behind its own rim and before the next one, how far to the side, and which petal it is.
struct Cut { high: f32, lip: f32, ahead: f32, side: f32, key: f32 }
// One layer of petals that lie over each other. The rim of each is an arch with mouldings that step down into a hollow,
// and flutes fan out from its root.
fn cut(q: vec2f, arch: f32, flutes: f32) -> Cut {
  var best = Cut(-1.0, 0.0, 0.0, 0.0, 0.0); let first = floor(q.x); var ahead = 9.0;
  for (var k = 2.0; k > -1.5; k -= 1.0) {
    let row = first + k; let across = q.y + 0.5 * row; let column = floor(across + 0.5); let side = across - column;
    let far = abs(2.0 * side);
    let lip = q.x - row + arch * (1.0 - far * mix(far, 1.0, 0.35));
    if (lip <= 0.0) { ahead = min(ahead, -lip); continue; }
    let step_ = lip * 6.0; let part = fract(step_); let mould = (floor(step_) + smoothstep(0.5, 0.95, part)) / 6.0;
    let deep = mix(max(lip - 0.1, 0.0), mould, (1.0 - smoothstep(0.45, 0.8, lip)) * (1.0 - flutes));
    let fan = abs(sin(side * 3.0 * TURN)) * smoothstep(0.05, 0.4, lip) * (1.0 - 0.5 * far);
    let high = smoothstep(0.0, 0.05, lip) * (0.12 + 0.88 * exp(-1.9 * deep) * (1.0 - 0.45 * far * far) + 0.26 * flutes
      * fan * exp(-0.8 * lip));
    if (best.high >= 0.0) { ahead = 0.0; } // a petal above it reaches over this place
    if (high > best.high) {
      best = Cut(high, lip, ahead, side, 4.0 * row + 2.0 * column + (row - 2.0 * floor(row * 0.5))); }
  }
  return best;
}
// From a place in w to the grid of petals. Whole numbers of them go around, and rows shift by whole pairs, so it
// closes.
fn grid(at: vec2f) -> vec2f {
  var p = vec2f(at.x - fallen, at.y + turned + twist * at.x);
  p += bend * vec2f(sin(p.y + p.x), cos(p.y - p.x + 2.0) + 0.4 * sin(2.0 * p.x + p.y));
  return vec2f(5.0 * p.x - 2.0 * p.y, 5.0 * p.y + 2.0 * p.x) / TURN;
}
// Three small petals lie along each large one, and each finer layer lies across the one above it.
fn smaller(q: vec2f, one: Cut) -> vec2f { return 3.0 * q + vec2f(0.9 * one.high, 0.0); }
fn finer(q: vec2f, way: f32, it: Cut) -> vec2f {
  return vec2f(q.x - 2.0 * way * q.y + 0.6 * it.high, q.y + 2.0 * way * q.x); }
// The rims stay smooth, and the hollows are carved again.
fn inside(it: Cut) -> f32 { return smoothstep(0.13, 0.5, it.lip) * smoothstep(0.02, 0.4, it.ahead); }
// The two large layers are enough for what hides what. The second one only counts where it could reach this level.
fn rough(at: vec2f, level: f32) -> f32 {
  let q = grid(at); let one = cut(q, pattern.x, pattern.y); if (one.high + 0.44 < level) { return one.high; }
  let two = cut(smaller(q, one), pattern.z, 1.0 - pattern.y);
  return one.high * fine.x + 0.44 * two.high * fine.y * inside(one);
}
struct Place { high: f32, one: Cut, two: Cut, three: Cut }
fn whole(at: vec2f) -> Place {
  let q = grid(at); let one = cut(q, pattern.x, pattern.y); let q2 = smaller(q, one);
  let two = cut(q2, pattern.z, 1.0 - pattern.y); let q3 = finer(q2, 1.0, two);
  let three = cut(q3 + hats * vec2f(0.35 * sin(TURN * q2.y), 0.35 * sin(TURN * q2.x)), pattern.x, pattern.y);
  let four = cut(finer(q3, -1.0, three) + hats * vec2f(0.6 * sin(TURN * q3.y), 0.0), pattern.z, 0.5);
  let within = inside(one); let more = within * inside(two);
  return Place(one.high * fine.x + 0.44 * two.high * fine.y * within + 0.12 * three.high * fine.z * more + 0.04
    * four.high * fine.w * more, one, two, three);
}
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let screen = (uv - 0.5) * wide; let A = vec2f(x, y); let B = vec2f(z, w);
  fallen = (number(0) + number(1)) / 32.0; turned = (number(2) + number(3)) / 32.0;
  twist = number(4); bend = number(5); let relief = number(7); hats = number(8); calm = number(9);
  let speed = number(10);

  // The points lie on a ball, seen flat. Turning the ball by half a turn about another axis makes them trade places,
  // and near and far as well.
  let angle = number(6) * TURN * 0.5; let e = vec2f(cos(angle), sin(angle)); let half = (A - B) * 0.5;
  let place = over(screen - (A + B) * 0.5, half); const H = 1.35; let c = vec2f(0.0, H); let d = vec2f(0.0, -1.0 / H);
  let m11 = c - times(d, e); let m12 = e - vec2f(1.0, 0.0); let m21 = vec2f(1.0, 0.0) - e; let m22 = times(c, e) - d;
  let up1 = m11 - m21; let low1 = m11 + m21; let up = times(up1, place) + m12 - m22;
  let low = times(low1, place) + m12 + m22;
  let ratio = over(up, low); let at = vec2f(0.5 * log(max(dot(ratio, ratio), 1e-20)), atan2(ratio.y, ratio.x));
  let grow = over(over(up1, up) - over(low1, low), half); let scale = length(grow); let way = grow / max(scale, 1e-6);

  // What is too small for the pixels, or passes too fast, fades out.
  let pixel = scale / size.y; let small = max(pixel, speed / 60.0 * 0.45) * 0.857;
  fine = 1.0 - smoothstep(vec4f(0.16), vec4f(0.42), small * vec4f(1.0, 3.0, 6.7, 15.0));
  let lively = number(12) * (1.0 - 0.7 * calm); fine *= vec4f(1.0, 0.45 + 0.55 * lively, 0.12 + 0.88 * lively, lively);
  let stream = at.x - fallen;
  pattern = a(vec2f(fract(stream / LOOP), 0.125)).xyz;
  pattern = vec3f(mix(0.25, 1.0, pattern.x), pattern.y, mix(0.3, 1.0, pattern.z));

  // We look into the stream at an angle, so what is high hides what is behind it.
  let lean = vec2f(0.5, 0.12) * relief; var over_it = 1.12; var under = 0.0;
  for (var i = 1; i <= 40; i++) {
    under = 1.12 - 0.028 * f32(i);
    if (rough(at + lean * (under - 0.5), under) >= under) { break; }
    over_it = under;
  }
  for (var i = 0; i < 8; i++) { let middle = 0.5 * (over_it + under);
    if (rough(at + lean * (middle - 0.5), middle) >= middle) { under = middle; } else { over_it = middle; } }
  let hit = at + lean * (0.5 * (over_it + under) - 0.5);
  let it = whole(hit); let step_ = max(pixel * 0.8, 0.004); const HIGH = 0.62;
  var slope = vec2f(whole(hit + vec2f(step_, 0.0)).high - it.high, whole(hit + vec2f(0.0, step_)).high - it.high)
    / step_ * HIGH * relief;
  slope *= min(1.0, 2.6 / max(length(slope), 1e-4)); // a cliff is no steeper than this, or its edge would sparkle
  let across = vec2f(way.x * slope.x + way.y * slope.y, way.x * slope.y - way.y * slope.x);
  let normal = normalize(vec3f(-across, 1.0));

  let sun = normalize(vec3f(-0.62, -0.55, 0.62)); let toward = times(way, sun.xy) ; var shade = 1.0;
  for (var i = 0; i < 7; i++) {
    let far = 0.06 + 0.10 * f32(i) * (1.0 + 0.12 * f32(i)); let ray = it.high * 0.97 + far / (HIGH * relief);
    if (ray > 1.12) { break; } let above = rough(hit + toward * far, ray) - ray;
    shade = min(shade, 1.0 - clamp(above * 7.0 / (1.0 + 4.0 * far), 0.0, 1.0));
  }

  // Each petal has the colors from where it is in the stream, so a new harmony comes in petal by petal.
  let own = (stream + hit.x - at.x - it.one.lip * 1.0) / LOOP; let first = a(vec2f(fract(own), 0.375)).rgb;
  let second = a(vec2f(fract(own), 0.625)).rgb; let inlay = a(vec2f(fract(own), 0.875)).rgb;
  let luck = chance(it.one.key - 174.0 * floor(it.one.key / 174.0));
  let swap = step(0.7, luck); let face = mix(first, second, swap); let hollow = mix(second, first, swap);
  var paint = mix(face, hollow, smoothstep(0.35, 0.75, it.one.lip) * 0.9);
  paint = mix(paint, mix(face, inlay, 0.35), smoothstep(0.10, 0.02, it.two.lip) * fine.y * inside(it.one) * 0.8);
  // The rim is a thin inlay, and where paint lies deep it is darker and richer.
  let rim = max(smoothstep(0.105, 0.09, it.one.lip), smoothstep(0.02, 0.0, it.one.ahead));
  paint = mix(paint, inlay, rim * fine.x);
  // it is dark below a rim paint = pow(paint, vec3f(mix(1.5, 1.0, deep)));
  let deep = smoothstep(0.12, 0.85, it.high) * mix(1.0, 0.35, smoothstep(0.03, 0.0, it.one.lip))
  * mix(0.3, 1.0, smoothstep(0.0, 0.45, it.one.ahead));
  let lit = max(dot(normal, sun), 0.0) * mix(0.06, 1.0, shade); let sky = 0.20 - 0.14 * normal.y;
  let shine = pow(max(dot(reflect(-sun, normal), vec3f(0.0, 0.0, 1.0)), 0.0), 14.0) * shade * 0.16;
  var light = (paint * (lit * 1.9 * vec3f(1.0, 0.94, 0.84) + sky * vec3f(0.72, 0.84, 1.15)) + shine
    * vec3f(1.0, 0.95, 0.88)) * mix(0.07, 1.0, deep);
  // Both ends are dark.
  light = mix(light, first * 0.06, smoothstep(2.6, 5.0, abs(at.x)));
  // Bright paint gets paler, not harsher.
  let bright = dot(light, vec3f(0.25, 0.6, 0.15));
  light = mix(light, vec3f(bright), 0.10 + 0.25 * smoothstep(0.2, 1.0, max(light.r, max(light.g, light.b))));
  light = light / (1.0 + 0.35 * light);
  return vec4f(pow(clamp(light * 1.25 * mix(0.45, 1.0, smoothstep(0.5, 2.6, scale)), vec3f(0.0), vec3f(1.0)),
    vec3f(1.0 / 2.2)), 1.0);
}`;

const EDGES = `// Takes the teeth off hard edges and single stray pixels away, and leaves the rest as it is.
fn bright(it: vec3f) -> f32 { return dot(it, vec3f(0.3, 0.59, 0.11)); }
fn color(uv: vec2f) -> vec4f {
  let e = 1.0 / size; let l0 = a(uv - vec2f(e.x, 0.0)).rgb; let r0 = a(uv + vec2f(e.x, 0.0)).rgb;
  let u0 = a(uv - vec2f(0.0, e.y)).rgb; let d0 = a(uv + vec2f(0.0, e.y)).rgb;
  // No pixel is brighter or darker than all of its neighbors.
  let m = clamp(a(uv).rgb, min(min(l0, r0), min(u0, d0)), max(max(l0, r0), max(u0, d0)));
  let nw = bright(a(uv + vec2f(-e.x, -e.y) * 0.5).rgb); let ne = bright(a(uv + vec2f(e.x, -e.y) * 0.5).rgb);
  let sw = bright(a(uv + vec2f(-e.x, e.y) * 0.5).rgb); let se = bright(a(uv + vec2f(e.x, e.y) * 0.5).rgb);
  let here = bright(m);
  let least = min(here, min(min(nw, ne), min(sw, se))); let most = max(here, max(max(nw, ne), max(sw, se)));
  if (most - least < 0.04) { return vec4f(m, 1.0); }
  var way = vec2f(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  way = clamp(way / (min(abs(way.x), abs(way.y)) + 0.02), vec2f(-8.0), vec2f(8.0)) * e;
  let one = 0.5 * (a(uv - way / 6.0).rgb + a(uv + way / 6.0).rgb);
  let two = 0.5 * one + 0.25 * (a(uv - way * 0.5).rgb + a(uv + way * 0.5).rgb); let l = bright(two);
  return vec4f(select(two, one, l < least || l > most), 1.0);
}`;

let flow: Flow = { ...emptyFlow('Whorl'), length: LENGTH, width: 1920, height: 1080 };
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
/** A shader whose four numbers come from signals. */
function shader(name: string, code: string, inputs: Ref[], four: [Ref, number][]) {
  const id = add('shader', name, { code, x: 0, y: 0, z: 0, w: 0 }, inputs);
  four.forEach(([it, channel], i) => drive(id, 'xyzw'[i], it, channel));
  return id;
}
const RANGE = 'From lowest to highest';
const lines = (list: Record<string, string>) =>
  Object.entries(list)
    .map(([name, it]) => `${name} = ${it}`)
    .join('\n');

const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });

// The kick. The bass has the same pitch, but never comes near the top of the range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const shove = add('envelope', 'Shove', { rise: 0.03, fall: 0.4, curve: 2.2 }, [kick]);
const swell = add('envelope', 'Swell', { rise: 0.15, fall: 0.4, curve: 1.3 }, [kick]);
const drumming = add('envelope', 'Drums go on', { rise: 0.1, stay: 0.7, fall: 1.4, curve: 1 }, [kick]);
const drums = add('smooth', 'Drums', { rise: 0.15, fall: 0.5 }, [drumming]);

// When the drums have been out for a while, the next kick turns the space inside out.
const out = add('timer', 'Drums are out', { seconds: 2.5, curve: 'Straight' }, [kick]);
const breaks = add('count', 'Breaks so far', { until: 0, step: 1 }, [[out, 1]]);
const returned = add('hold', 'Drums are back', {}, [breaks, kick]);
const turn = add('spring', 'Inside out', { speed: 0.5, bounce: 0.12 }, [returned]);

const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const bass = add('smooth', 'Bass, softer', { rise: 0.06, fall: 0.35 }, [lowRange]);

const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissRange = add('overTime', 'Hi-hats, 0 to 1', { how: RANGE, seconds: 12 }, [hiss]);
const shiver = add('smooth', 'Shiver', { rise: 0.01, fall: 0.09 }, [hissRange]);
// Whether there are hi-hats at all. They unfold the finer carving, which is not there without them.
const hat = add('beat', 'A hi-hat', { jump: 1.2, gap: 0.1, floor: 0.35 }, [hissRange]);
const hatting = add('envelope', 'Hi-hats go on', { rise: 0.05, stay: 1, fall: 1, curve: 1 }, [hat]);
const lively = add('smooth', 'Lively', { rise: 0.35, fall: 0.8 }, [hatting]);

const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 1100, gain: 2, fall: 0.3 }, [music]);
const chord = add('smooth', 'Chord', { rise: 0.3, fall: 0.6 }, [pitches]);
// Each pitch by its own range, so that a chord stands out from the ones around it. Then three pitches make a note,
// and that is taken to a power, so that a few of them choose the pattern.
const pitchRange = add('overTime', 'Pitches, 0 to 1', { how: RANGE, seconds: 14 }, [chord]);
const eight = Array.from({ length: 8 }, (_, i) => `n${i + 1}`);
const strongest = add(
  'formula',
  'Eight notes',
  { code: eight.map((it, i) => `${it} = (a${3 * i + 1} + a${3 * i + 2} + a${3 * i + 3}) / 3`).join('\n') },
  [pitchRange],
);
const top = add('channels', 'Strongest note', { how: 'Largest', first: 1, count: 8 }, [strongest]);
const notes = add(
  'formula',
  'Notes',
  { code: eight.map((it, i) => `${it} = pow(a${i + 1} / max(b, 0.02), 4)`).join('\n') },
  [strongest, top],
);
const WANTS = {
  arch: [0.05, 0.95, 0.55, 0.2, 0.8, 0.4, 1, 0],
  ribs: [0.7, 0.2, 1, 0.4, 0, 0.9, 0.5, 0.1],
  inner: [0, 0.35, 0.2, 0.55, 0.45, 0.8, 0.65, 1],
};
const sum = (by: number[]) => by.map((it, i) => `${it} * a${i + 1}`).join(' + ');
const chosen = add(
  'formula',
  'What they choose',
  {
    code: lines(
      Object.fromEntries(
        Object.entries(WANTS).map(([it, by]) => [
          it,
          `clamp(((${sum(by)} + 0.01) / (${sum(by.map(() => 1))} + 0.02) - 0.5) * 2 + 0.5, 0, 1)`,
        ]),
      ),
    ),
  },
  [notes],
);

// Single notes come and go, but a harmony lasts. So the average of the last second is compared with the one before it.
const lately = add('overTime', 'The last second', { how: 'Average', seconds: 1 }, [pitches]);
const earlier = add('delay', 'The second before', { seconds: 1 }, [lately]);
const many = Array.from({ length: 24 }, (_, i) => i + 1);
const differs = add('formula', 'Difference', { code: many.map((i) => `d${i} = abs(a${i} - b${i})`).join('\n') }, [
  lately,
  earlier,
]);
const difference = add('channels', 'All differences', { how: 'Sum', first: 1, count: 24 }, [differs]);
const all = add('channels', 'All pitches', { how: 'Sum', first: 1, count: 24 }, [lately]);
const news = add('formula', 'How new it sounds', { code: 'x = a / max(b, 0.01)' }, [difference, all]);
const changes = add('beat', 'New harmony', { jump: 1.3, gap: 2.2, floor: 0.17 }, [news]);
const pattern = add('hold', 'Pattern', {}, [chosen, changes]);
const turnsTaken = add('count', 'Harmonies so far', { until: 2, step: 1 }, [changes]);
const colors = add('formula', 'Colors', { code: `which = floor(t / 32) * 2 + a` }, [turnsTaken]);
const birth = add('envelope', 'Birth', { rise: 0.9, stay: 0.1, fall: 0.6, curve: 1 }, [changes]);

const drumsAndHats = add('mix', 'Drums and hi-hats', { how: 'Side by side' }, [drums, lively]);
// How fast we fall. All of it is a speed, which Fallen adds up, so the way never jumps.
const speed = add('formula', 'Falling', { code: 'speed = 0.045 + b * (0.2 + 0.4 * b2) + (3 + 0.9 * b2) * a' }, [
  shove,
  drumsAndHats,
]);
const passing = add('smooth', 'Falling, softer', { rise: 0.12, fall: 0.2 }, [speed]);
const fallen = add('accumulate', 'Fallen', { times: 1, wrap: LOOP }, [speed]);
const spinning = add('formula', 'Turning', { code: 'speed = 0.01 + 0.22 * a * b' }, [bass, drums]);
const spun = add('accumulate', 'Turned', { times: 1, wrap: 6.2831853 }, [spinning]);
// A shader's numbers are exact to one part in 2048, so each place is a whole number and a rest.
const exact = add('mix', 'Fallen and turned', { how: 'Side by side' }, [fallen, spun]);
const split = add(
  'formula',
  'In two parts',
  { code: lines({ fallen: 'floor(a * 32)', rest: 'fract(a * 32)', turned: 'floor(a2 * 32)', more: 'fract(a2 * 32)' }) },
  [exact],
);

const bassAndDrums = add('mix', 'Bass and drums', { how: 'Side by side' }, [bass, drums]);
const bent = add('formula', 'Bend', { code: lines({ twist: '0.12 + 0.35 * a', bend: '0.05 + 0.16 * a' }) }, [
  bassAndDrums,
]);
const bending = add('spring', 'Bending', { speed: 1.4, bounce: 0.35 }, [bent]);
const shape = add('formula', 'Relief', { code: lines({ turn: 'a - 2 * floor(a / 2)', relief: '0.85 + 0.35 * b' }) }, [
  turn,
  swell,
]);
const rest = add('formula', 'Calm', { code: 'calm = 1 - a' }, [drums]);
const calm = add('smooth', 'Calm, softer', { rise: 1.2, fall: 0.8 }, [rest]);
const head = add('formula', 'How far the new one is', { code: 'place = -6.5 + 5 * (1 - (1 - a) * (1 - a))' }, [birth]);

// The two points wander, and the mouse takes hold of one.
const round = `t * 6.2831853 / ${LENGTH}`;
const wander = add(
  'formula',
  'Where the points go',
  {
    code: lines({
      ax: `-0.40 + 0.13 * sin(${round} * 5) + 0.06 * sin(${round} * 11 + 1) - 0.36 * a`,
      ay: `0.13 + 0.12 * cos(${round} * 7) + 0.05 * sin(${round} * 13) + 0.12 * a`,
      bx: `0.42 + 0.12 * sin(${round} * 6 + 2) + 0.05 * sin(${round} * 13) + 0.38 * a`,
      by: `-0.15 + 0.13 * sin(${round} * 8 + 1) + 0.04 * cos(${round} * 11) - 0.14 * a`,
    }),
  },
  [calm],
);
const mouse = add('mouse', 'Mouse');
const taken = add(
  'formula',
  'The mouse takes one',
  {
    code: lines({
      ax: 'mix(b, a * 0.8889, min(1, (abs(a) + abs(a2)) * 1000))',
      ay: 'mix(b2, 0 - a2 * 0.5, min(1, (abs(a) + abs(a2)) * 1000))',
      bx: 'b3',
      by: 'b4',
    }),
  },
  [mouse, wander],
);
const points = add('spring', 'Two points', { speed: 0.9, bounce: 0.3 }, [taken]);

const one = shader(
  'Numbers 1',
  NUMBERS(0),
  [],
  [
    [split, 0],
    [split, 1],
    [split, 2],
    [split, 3],
  ],
);
const two = shader(
  'Numbers 2',
  NUMBERS(1),
  [one],
  [
    [bending, 0],
    [bending, 1],
    [shape, 0],
    [shape, 1],
  ],
);
const three = shader(
  'Numbers 3',
  NUMBERS(2),
  [two],
  [
    [shiver, 0],
    [calm, 0],
    [passing, 0],
    [head, 0],
  ],
);
const numbers = shader('Numbers 4', NUMBERS(3), [three], [[lively, 0]]);
const before = add('feedback', 'Memory before', { keep: 1, zoom: 1 });
const memory = shader(
  'Memory',
  MEMORY,
  [before, numbers],
  [
    [pattern, 0],
    [pattern, 1],
    [pattern, 2],
    [colors, 0],
  ],
);
wire(memory, before, 0);
const softer = add('shader', 'Memory, softer', { code: SOFTER }, [memory]);
const carving = shader(
  'Carving',
  CARVING,
  [softer, numbers],
  [
    [points, 0],
    [points, 1],
    [points, 2],
    [points, 3],
  ],
);
const smooth = add('shader', 'Clean edges', { code: EDGES }, [carving]);
add('screen', 'Screen', {}, [smooth]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [smooth, music]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync(process.argv[2] ?? 'public/examples/whorl.yggf', `${JSON.stringify(flow, null, 1)}\n`);
