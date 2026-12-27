/**
 * Writes "Veil": thin sheets of light in the dark. Each one is a real sheet that is folded, and its light adds up where
 * it lies over itself. Run it with `node --experimental-strip-types scripts/veil.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Ease, type Flow, type SettingValue } from '../src/flow/types.ts';

const LENGTH = 120;

/**
 * A sheet is made of threads, side by side. The image of the folds has a column for each thread and a row for each
 * height, and says
 * how far across the thread is there. The sheets are side by side in it, a quarter of the image each.
 */
const SHEETS = `const SHEETS = 4; const TALL = 2.2; const GROUP = 16;
const TURN = 6.2831853 / ${LENGTH}.0;
// How a sheet is turned. Everything that moves goes around a whole number of times, so the end runs into the start.
fn turned(k: i32) -> mat2x2f {
  let lean = array<f32, 4>(0.42, -0.62, 1.05, -0.2)[k] + 0.16
    * sin(time * TURN * array<f32, 4>(1.0, -1.0, 1.0, 2.0)[k] + f32(k) * 1.9);
  let c = cos(lean); let s = sin(lean); return mat2x2f(c, s, -s, c);
}
// How many threads a sheet has, and where in the image one of them is.
fn threads_of() -> i32 { return min(i32(size.x) / SHEETS, 240); }
fn spot(k: i32, i: i32) -> f32 {
  let across = i32(size.x) / SHEETS;
  return (f32(k * across) + floor((f32(i) + 0.5) * f32(across) / f32(threads_of())) + 0.5) / size.x;
}
// The sheet and the thread at a place in the image.
fn thread_at(at: f32) -> vec2i {
  let across = i32(size.x) / SHEETS; let column = i32(at * size.x); let k = min(column / across, SHEETS - 1);
  return vec2i(k, min(i32((f32(column - k * across) + 0.5) * f32(threads_of()) / f32(across)), threads_of() - 1));
}
`;

const STIR = `// Where the hand has moved the water, which takes the sheets along and then lets go of them slowly.
// Red and green are to the right and to the left, blue and alpha down and up. x and y are the hand, z and w where it
// was.
fn moved(uv: vec2f) -> vec2f { let it = a(uv); return vec2f(it.r - it.g, it.b - it.a); }
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let p = (uv - 0.5) * wide; let e = vec2f(0.005) / wide;
  let around = 0.25 * (moved(uv + vec2f(e.x, 0.0)) + moved(uv - vec2f(e.x, 0.0)) + moved(uv + vec2f(0.0, e.y))
    + moved(uv - vec2f(0.0, e.y)));
  var it = mix(moved(uv), around, 0.35) * 0.991;
  let hand = vec2f(x, -y) * 0.5 * wide; let pull = vec2f(x - z, w - y) * 0.5 * wide;
  let far = (p - hand) / 0.15;
  it += pull * exp(-dot(far, far)) * 0.27;
  it *= 1.0 / max(1.0, length(it) / 0.9);
  return vec4f(max(it.x, 0.0), max(-it.x, 0.0), max(it.y, 0.0), max(-it.y, 0.0)) + 0.0008;
}`;

const FOLDS = `// Where each thread of each sheet is. Red is how far across, green the same but finer, blue how much
// light it has, alpha how soft it looks.
// a is how the hand has moved the water. x is how folded the sheets are, y how close they are, and z what is in focus.
${SHEETS}
fn grain(i: f32) -> f32 { return fract(sin(i * 91.17 + 3.1) * 43758.5453); }
fn hill(at: f32) -> f32 { let i = floor(at); let f = at - i;
  return mix(grain(i), grain(i + 1.0), f * f * (3.0 - 2.0 * f)); }
// A thread's place across (x) and toward us (y), at a height.
fn thread(k: i32, u: f32, y: f32) -> vec2f {
  let t = time * TURN; let c = f32(k) * 2.4;
  let sway = array<f32, 4>(0.10, -0.05, 0.05, 0.0)[k] + 0.22 * sin(t + c) + 0.20 * sin(y * 1.7 + t * 2.0 + c * 1.3)
    + 0.06 * sin(y * 3.9 - t * 3.0 + c);
  // A sheet is gathered in one place, as if held there, and falls open away from it.
  let held = 0.5 + 0.5 * sin(y * array<f32, 4>(1.9, 1.5, 2.1, 1.2)[k] - t * 2.0 + c * 0.7);
  let open = mix(0.22, 1.25, held * held * (3.0 - 2.0 * held));
  let wide = array<f32, 4>(0.66, 0.60, 0.50, 0.95)[k] * open;
  let big = u * 4.6 + 1.5 * sin(y * 1.35 + t * 2.0 + c) + 0.8 * sin(u * 2.3 - y * 2.1 + t * 3.0 + c * 2.0) + c;
  let small = u * 11.0 - 1.9 * sin(y * 1.9 - t * 3.0 + c * 1.7) + 1.1 * sin(u * 3.7 + y * 2.6 + t * 3.0) + c * 3.0;
  let one = x * 0.30 * (0.35 + 0.65 * open) * (0.75 + 0.6 * sin(y * 1.1 + u * 1.4 - t * 2.0 + c));
  let two = x * 0.085 * (0.3 + 0.7 * open) * (0.8 + 0.9 * sin(y * 1.6 - u * 2.2 + t * 3.0 + c * 0.6));
  // Creases, only here and there.
  let fine = u * 25.0 + 2.2 * sin(y * 2.3 + t * 3.0 + c) + 1.4 * sin(u * 5.1 - y * 3.0 - t * 3.0 + c);
  let three = x * 0.034 * (0.2 + 0.8 * open) * smoothstep(-0.1, 0.9, sin(y * 1.8 + u * 3.1 - t * 3.0 + c * 1.9));
  return vec2f(sway + wide * u + one * sin(big) + two * sin(small) + three * sin(fine), one * cos(big) + two
    * cos(small) + three * cos(fine));
}
fn color(uv: vec2f) -> vec4f {
  let which = thread_at(uv.x); let k = which.x; let u = f32(which.y) / f32(threads_of() - 1) * 2.0 - 1.0;
  let y0 = (uv.y - 0.5) * TALL;
  let turn = turned(k);
  let calm = thread(k, u, y0 / y).x * y;
  let place = turn * vec2f(calm, y0) / vec2f(aspect, 1.0) + 0.5;
  let it = a(clamp(place, vec2f(0.0), vec2f(1.0))); let moved = vec2f(it.r - it.g, it.b - it.a) * turn;
  let height = (y0 - moved.y) / y;
  let here = thread(k, u, height); let next = thread(k, u, height + 0.01);
  let put = clamp((here.x * y + moved.x) * 0.25 + 0.5, 0.0, 0.999); let rough = floor(put * 256.0) / 256.0;

  let t = time * TURN; let c = f32(k) * 2.4;
  let ends = smoothstep(1.0, 0.45, abs(u)); let far = (height - 0.35 * sin(t * 2.0 + c * 1.1)) / 0.62;
  let clouds = 0.55 + 0.45 * sin(u * 2.6 + height * 2.2 + t * 3.0 + c)
    * sin(height * 3.1 - u * 1.3 - t * 2.0 + c * 2.0);
  var threads = 0.35 + 0.8 * hill(u * 17.0 + 40.0 + c) * hill(u * 41.0 + 90.0 + c) * 1.6 + 0.35
    * hill(u * 70.0 + 70.0 + c);
  // The one far behind is only a haze.
  if (k == 3) { threads = 0.8; }
  // What is near us is brighter, so one side of a fold can be told from the other.
  let near = mix(0.18, 1.5, smoothstep(-0.28, 0.32, here.y));
  let light = array<f32, 4>(1.0, 1.0, 0.5, 0.35)[k] * ends * exp(-far * far) * clouds * clouds * threads * near;
  let away = abs(here.y - z + array<f32, 4>(0.0, 0.05, -0.15, -0.9)[k]);
  let slant = clamp((next.x - here.x) / 0.01, -6.0, 6.0);
  let soft = (0.0022 + 0.055 * away * away + 0.012 * away + select(0.0, 0.05, k == 3)) * y * sqrt(1.0 + slant * slant);
  return vec4f(rough, (put - rough) * 256.0, light, soft);
}`;

const REACH = `// How far each bundle of threads reaches, from red to green, so Veils can skip those that are somewhere
// else. Blue is its brightest light.
${SHEETS}
fn color(uv: vec2f) -> vec4f {
  let which = thread_at(uv.x); let first = which.y / GROUP * GROUP; var low = 9.0; var high = -9.0; var light = 0.0;
  for (var i = first; i <= min(first + GROUP, threads_of() - 1); i++) {
    let it = a(vec2f(spot(which.x, i), uv.y)); let at = it.r + it.g / 256.0; let soft = it.a * 0.25;
    low = min(low, at - soft); high = max(high, at + soft); light = max(light, it.b);
  }
  return vec4f(low - 0.001, high + 0.001, light, 1.0);
}`;

const VEILS = `// Adds up the light of all threads that pass here. a is the folds, and b how far each bundle of threads
// reaches.
// Where a sheet turns back its threads lie close together, and that is what makes the bright edges. x is how warm the
// colors are.
${SHEETS}
fn sum(t: f32) -> f32 { let c = clamp(t, -1.0, 1.0); return c * (15.0 - c * c * (10.0 - 3.0 * c * c)) / 16.0; }
// Thin light is deep in color, and gets clearer where there is more of it.
fn dye(k: i32, u: f32, much: f32) -> vec3f {
  let blue = mix(vec3f(0.09, 0.07, 0.70), vec3f(0.36, 0.47, 1.00), smoothstep(0.0, 2.2, much));
  let red = mix(vec3f(0.72, 0.02, 0.09), vec3f(1.00, 0.36, 0.17), smoothstep(0.0, 2.2, much));
  let warm = array<f32, 4>(0.0, 1.0, 0.12, 0.0)[k];
  // From one to the other it goes by way of silver, as halfway between them would be purple.
  let part = clamp(mix(warm, 1.0 - warm, x) + 0.10 * u, 0.0, 1.0);
  let silver = mix(vec3f(0.12, 0.13, 0.22), vec3f(0.72, 0.70, 0.71), smoothstep(0.0, 2.2, much));
  return mix(mix(blue, red, smoothstep(0.35, 0.65, part)), silver, 1.0 - smoothstep(0.0, 0.42, abs(part - 0.5)));
}
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0); let across = threads_of(); var light = vec3f(0.0);
  for (var k = 0; k < SHEETS; k++) {
    var all = 0.0; var place = 0.0;
    let q = p * turned(k); let row = q.y / TALL + 0.5; let me = q.x * 0.25 + 0.5;
    for (var first = 0; first < across - 1; first += GROUP) {
      let reach = b(vec2f(spot(k, first), row));
      if (me < reach.r || me > reach.g || reach.b < 0.0005) { continue; }
      var before = a(vec2f(spot(k, first), row)); var sent = 0.0;
      for (var i = first + 1; i <= min(first + GROUP, across - 1); i++) {
        let it = a(vec2f(spot(k, i), row));
        let l = (before.r - me + before.g / 256.0) * 4.0; let r = (it.r - me + it.g / 256.0) * 4.0;
        let soft = 0.5 * (before.a + it.a);
        let gap = r - l; var near = 0.0;
        if (abs(gap) > 0.03 * soft) { near = (sum(r / soft) - sum(l / soft)) / gap; }
        else { let m = clamp(0.5 * (l + r) / soft, -1.0, 1.0); near = 0.9375 * (1.0 - m * m) * (1.0 - m * m) / soft; }
        sent += near * 0.5 * (before.b + it.b); before = it;
      }
      all += sent; place += sent * (f32(first + GROUP / 2) / f32(across) * 2.0 - 1.0);
    }
    all *= 2.0 / f32(across); place *= 2.0 / f32(across) / max(all, 1e-5);
    light += all * all / (all + 0.9) * dye(k, place, all);
  }
  return vec4f(light * 0.46, 1.0);
}`;

const FILM = `// How a film would see it: bright light goes pale, and the dark stays dark. x is how long it looks.
fn grain(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0);
  var light = a(uv).rgb * x * (1.0 - 0.45 * smoothstep(0.4, 1.05, length(p)));
  // Some of each color goes over into the others as it gets brighter.
  let bright = dot(light, vec3f(0.3, 0.5, 0.2));
  light = mix(light, vec3f(1.0, 0.93, 0.86) * bright * 1.1, smoothstep(0.35, 2.4, bright) * 0.85);
  light = 1.0 - exp(-light); light += vec3f(0.0005, 0.0005, 0.0012);
  // Less than one step of a screen's colors, so dark parts have no bands. It stays in place.
  let at = floor(uv * size); let fine = (grain(at) + grain(at + 71.0) - 1.0) / 255.0;
  return vec4f(pow(light, vec3f(1.0 / 2.2)) + fine, 1.0);
}`;

let flow: Flow = { ...emptyFlow('Veil'), length: LENGTH, width: 1920, height: 1080 };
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
const keys = (to: number, key: string, list: [number, number][], ease: Ease = 'smooth') => {
  flow = edits.setKeys(
    flow,
    to,
    key,
    list.map(([time, value]) => ({ time, value, ease })),
  );
};

const mouse = add('mouse', 'Mouse');
const hand = add('smooth', 'Hand', { rise: 0.12, fall: 0.12 }, [mouse]);
const late = add('smooth', 'Hand, a moment ago', { rise: 0.12, fall: 0.12 }, [hand]);
const stirBefore = add('feedback', 'Water before', { keep: 1, zoom: 1 });
const stir = add('shader', 'Water', { code: STIR, x: 0 }, [stirBefore]);
[
  [hand, 0, 'x'],
  [hand, 1, 'y'],
  [late, 0, 'z'],
  [late, 1, 'w'],
].forEach(([node, channel, key]) => drive(stir, key as string, node as number, channel as number));
wire(stir, stirBefore, 0);
const folds = add('shader', 'Folds', { code: FOLDS, x: 1, y: 1, z: 0 }, [stir]);
keys(folds, 'x', [
  [0, 1],
  [35, 1.3],
  [65, 0.8],
  [95, 1.25],
  [120, 1],
]);
keys(folds, 'y', [
  [0, 1],
  [30, 1.25],
  [62, 0.9],
  [92, 1.4],
  [120, 1],
]);
keys(folds, 'z', [
  [0, 0.1],
  [40, -0.15],
  [80, 0.2],
  [120, 0.1],
]);
const reach = add('shader', 'Reach', { code: REACH }, [folds]);
const veils = add('shader', 'Veils', { code: VEILS, x: 0 }, [folds, reach]);
keys(veils, 'x', [
  [0, 0.1],
  [35, 0.1],
  [62, 0.95],
  [90, 0.95],
  [120, 0.1],
]);
const glow = add('blur', 'Glow', { size: 0.045, glow: 0.3 }, [veils]);
const film = add('shader', 'Film', { code: FILM, x: 1 }, [glow]);
add('screen', 'Screen', {}, [film]);
add('record', 'Record', {}, [film]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync('public/examples/veil.yggf', `${JSON.stringify(flow, null, 1)}\n`);
