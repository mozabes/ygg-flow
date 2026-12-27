/**
 * Writes "Opal": a fluid made of nodes. Its ink is folded into thin layers, and lit as if it had a height. Run it with
 * `node --experimental-strip-types scripts/opal.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Ease, type Flow, type SettingValue } from '../src/flow/types.ts';

const LENGTH = 120;

/** Where the ink comes in. Every path closes after the whole timeline, so the end runs into the start. */
const SOURCES = `const TURN = 6.2831853 / ${LENGTH}.0;
fn source(i: i32, t: f32) -> vec2f {
  let k = f32(i); let q = t * TURN;
  return vec2f(0.72 * sin(q * (2.0 + k) + k * 2.4) + 0.12 * sin(q * 9.0 + k), 0.36 * cos(q * (3.0 + k * 2.0) + k * 1.7)
    + 0.08 * cos(q * 11.0 + k * 3.0));
}
fn pours(i: i32, t: f32) -> f32 { return smoothstep(-0.35, 0.5, sin(t * TURN * (7.0 + 2.0 * f32(i)) + f32(i) * 2.1)); }
`;
/** A softer look-up than the usual one, or thin lines would be gone within a second. */
const CRISP = `fn crisp(uv: vec2f) -> vec4f {
  let p = uv * size - 0.5; let i = floor(p); let f = p - i;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f); let w12 = w1 + w2;
  let p0 = (i - 0.5) / size; let p3 = (i + 2.5) / size; let p12 = (i + 0.5 + w2 / w12) / size;
  let sum = a(vec2f(p12.x, p0.y)) * w12.x * w0.y + a(vec2f(p0.x, p12.y)) * w0.x * w12.y + a(p12) * w12.x * w12.y
    + a(vec2f(p3.x, p12.y)) * w3.x * w12.y + a(vec2f(p12.x, p3.y)) * w12.x * w3.y;
  let all = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  let e = 0.5 / size; let l = a(uv + vec2f(e.x, e.y)); let r = a(uv - vec2f(e.x, e.y));
  let u = a(uv + vec2f(e.x, -e.y)); let d = a(uv + vec2f(-e.x, e.y));
  return clamp(sum / all, min(min(l, r), min(u, d)) * 0.9, max(max(l, r), max(u, d)) * 1.1);
}
`;

/** Slow hills, from -0.5 to 0.5 or so. */
const WAVES = `fn grain(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn hill(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2f(1.0, 0.0)), u.x), mix(grain(i + vec2f(0.0, 1.0)), grain(i + 1.0), u.x), u.y)
    - 0.5;
}
fn waves(p: vec2f) -> f32 { return hill(p) + 0.5 * hill(p * 2.03 + 5.0) + 0.25 * hill(p * 4.1 + 11.0); }
`;

const FLOW = `// How fast the water moves, worked out from how much it spins at every distance around this place.
// a is the spin, and b is the same but blurred, for what is far away. x is how fast it all goes.
fn spin(it: vec4f) -> f32 { return (it.r - it.g) * 0.01; }
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(1.0 / aspect, 1.0);
  var flow = vec2f(0.0); var r = 0.0028; let grow = 1.5; var start = 0.0;
  for (var j = 0; j < 14; j++) {
    for (var i = 0; i < 12; i++) {
      let angle = 0.5235988 * f32(i) + start; let way = vec2f(cos(angle), sin(angle));
      let at = uv + way * r * wide;
      let inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
      var it = 0.0; if (r > 0.05) { it = spin(b(at)); } else { it = spin(a(at)); }
      flow += it * inside * vec2f(way.y, -way.x) * r;
    }
    r *= grow; start += 0.39;
    // Far away, another angle in each frame, so no direction stands out.
    if (r > 0.05) { start += fract(time * 37.0) * 0.5235988; }
  }
  flow *= log(grow) / 12.0 * x;
  let edge = min(min(uv.x, 1.0 - uv.x) * aspect, min(uv.y, 1.0 - uv.y));
  flow *= smoothstep(0.0, 0.05, edge);
  let speed = length(flow);
  return vec4f(flow * min(1.0, 0.014 / max(speed, 1e-6)), speed * 60.0, 1.0);
}`;

const SPIN = `// Spin goes along with the water, and that is all a fluid needs. Red spins one way, green the other, and
// blue is how heavy the ink is.
// a is the spin before, b is the flow. x and y are the mouse, and z and w are where it was.
${SOURCES}${CRISP}${WAVES}
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let p = (uv - 0.5) * wide; let e = 1.5 / size;
  let old = crisp(uv - b(uv).xy / wide);
  var spin = (old.r - old.g) * 0.01 * 0.9975; var heavy = old.b * 0.996;
  if (a(uv).a < 0.5) { spin = 0.05 * waves(p * 5.0 + 3.0); }
  // Heavy ink sinks to one side and then the other, so it curls into mushrooms.
  let tilt = time * TURN * 2.0; let down = vec2f(sin(tilt), cos(tilt));
  let slope = vec2f(a(uv + vec2f(e.x, 0.0)).b - a(uv - vec2f(e.x, 0.0)).b, a(uv + vec2f(0.0, e.y)).b
    - a(uv - vec2f(0.0, e.y)).b) * size.y / 3.0;
  spin += 0.0000045 * (slope.x * down.y - slope.y * down.x);
  for (var i = 0; i < 4; i++) {
    let at = source(i, time); let way = normalize(at - source(i, time - 0.05) + 1e-6);
    let far = (p - at) / 0.045; let near = exp(-dot(far, far)) * pours(i, time);
    spin += 0.0022 * near * (far.x * way.y - far.y * way.x) * -2.0;
    heavy = max(heavy, near);
  }
  let mouse = vec2f(x * aspect, -y) * 0.5; let pull = (vec2f(x - z, w - y) * wide * 0.5);
  let far = (p - mouse) / 0.07; let near = exp(-dot(far, far));
  spin -= 3.0 * near * (far.x * pull.y - far.y * pull.x);
  spin = clamp(spin, -0.3, 0.3);
  return vec4f(max(spin, 0.0) * 100.0, max(-spin, 0.0) * 100.0, heavy, 1.0);
}`;

const INK = `// Which layer is where (red above the middle one, blue below it, which keeps more detail), and which
// colors are around there (green), carried by the flow (b).
// It isn't a color yet, so folding it a thousand times doesn't make it muddy.
${SOURCES}${CRISP}${WAVES}
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let p = (uv - 0.5) * wide; let turn = time * TURN;
  let drift = 0.8 * vec2f(cos(turn), sin(turn));
  let fresh = vec2f(0.6 + 0.62 * waves(p * 1.7 + drift * 2.0 + 0.5 * waves(p * 2.3 - drift)), 0.5 + 0.75
    * waves(p * 1.1 - drift * 1.5 + 21.0));
  // It is kept 8 times as large, as small numbers would be rounded.
  let old = crisp(uv - b(uv).xy / wide) / 8.0; var ink = vec2f(old.r - old.b + 0.6, old.g);
  ink = mix(ink, fresh, select(x * 0.01, 1.0, a(uv).a < 0.5));
  return vec4f(max(ink.x - 0.6, 0.0), clamp(ink.y, 0.0, 1.0), max(0.6 - ink.x, 0.0), 0.125) * 8.0
    + vec4f(0.0008, 0.0008, 0.0008, 0.0);
}`;

const RELIEF = `// Turns the ink into strata. Red is the height, green the layer, blue how thin the layers are here, and
// alpha the colors around.
// x is how many layers, y how round each one is, and z how much higher one is than the next.
fn one(uv: vec2f) -> vec2f { let it = a(uv) / 8.0; return vec2f(it.r - it.b + 0.6, it.g); }
fn ink(uv: vec2f) -> vec2f {
  let e = 1.5 / size; let l = vec2f(e.x, 0.0); let u = vec2f(0.0, e.y);
  return 0.25 * one(uv) + 0.125 * (one(uv + l) + one(uv - l) + one(uv + u) + one(uv - u)) + 0.0625
    * (one(uv + e) + one(uv - e) + one(uv + l - u) + one(uv - l + u));
}
fn chance(i: f32) -> f32 { return fract(sin(i * 91.17 + 3.1) * 43758.5453); }
fn color(uv: vec2f) -> vec4f {
  let e = 3.0 / size; let here = ink(uv); let layer = here.r * x;
  let slope = vec2f(ink(uv + vec2f(e.x, 0.0)).r - ink(uv - vec2f(e.x, 0.0)).r, ink(uv + vec2f(0.0, e.y)).r
    - ink(uv - vec2f(0.0, e.y)).r) * x * size.y / 6.0;
  let thin = length(slope); // layers in one height of the image
  let i = floor(layer); let f = layer - i; let wide = 1.0 / max(thin, 4.0);
  let bulge = sqrt(max(1.0 - pow(abs(2.0 * f - 1.0), 2.0), 0.0));
  let soft = clamp(thin * 0.009, 0.02, 0.5);
  let step_up = mix(chance(i - 1.0), chance(i), smoothstep(-soft, soft, f)) * step(f, 0.5)
    + mix(chance(i), chance(i + 1.0), smoothstep(1.0 - soft, 1.0 + soft, f)) * step(0.5, f);
  let shown = 1.0 / (1.0 + pow(thin * 3.0 / size.y, 2.0));
  let height = 0.012 + (bulge * min(wide, 0.07) * 0.2 * y + step_up * 0.012 * z * min(1.0, wide * 25.0)) * shown;
  return vec4f(height, layer, thin, here.g);
}`;

const LIGHT = `// The strata, seen from close by. a is the relief.
// x is how close, y is how far the camera leans, z is where it is around, and w goes through the colors.
const HIGH = 0.039;
// Four look-ups for a rounder curve between the pixels, so steep sides have no teeth.
fn look(at: vec2f) -> vec4f {
  let p = (at / vec2f(aspect, 1.0) + 0.5) * size - 0.5; let i = floor(p); let f = p - i; let g = 1.0 - f;
  let w0 = g * g * g / 6.0; let w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f); let w2 = 2.0 / 3.0 - 0.5 * g * g * (2.0 - g);
  let w3 = f * f * f / 6.0;
  let l = w0 + w1; let m = w2 + w3; let pl = (i - 0.5 + w1 / l) / size; let pm = (i + 1.5 + w3 / m) / size;
  return a(pl) * l.x * l.y + a(vec2f(pm.x, pl.y)) * m.x * l.y + a(vec2f(pl.x, pm.y)) * l.x * m.y + a(pm) * m.x * m.y;
}
fn high(at: vec2f) -> f32 { return look(at).r; }
fn chance(i: f32) -> f32 { return fract(sin(i * 57.31 + 1.7) * 43758.5453); }
fn hue(t: f32) -> vec3f { return 0.5 + 0.5 * cos(6.2831853 * (t + vec3f(0.0, 0.33, 0.67))); }
// The color of a layer, and in alpha how much of a metal it is.
fn stratum(i: f32, around: f32) -> vec4f {
  let c = chance(i); let t = clamp(around + (chance(i + 40.0) - 0.5) * 0.8, 0.0, 1.0);
  let night = mix(vec3f(0.006, 0.014, 0.045), vec3f(0.035, 0.006, 0.030), w);
  let deep = mix(vec3f(0.010, 0.085, 0.200), vec3f(0.230, 0.012, 0.070), w);
  let clear = mix(vec3f(0.010, 0.210, 0.235), vec3f(0.620, 0.075, 0.030), w);
  let pale = mix(vec3f(0.400, 0.440, 0.400), vec3f(0.640, 0.380, 0.260), w);
  if (c > 0.87) { return vec4f(1.0, mix(0.56, 0.46, w), 0.17, 1.0); }
  var to = mix(night, deep, smoothstep(0.1, 0.4, t)); to = mix(to, clear, smoothstep(0.42, 0.68, t));
  to = mix(to, pale, smoothstep(0.76, 0.92, t));
  if (c < 0.3) { to = night; }
  return vec4f(to * (0.75 + 0.5 * chance(i + 7.0)), 0.0);
}
// A dark room with long windows and a warm lamp.
fn room(d: vec3f) -> vec3f {
  var c = mix(vec3f(0.01, 0.014, 0.025), vec3f(0.06, 0.08, 0.13), smoothstep(-0.2, 1.0, d.z));
  let q = d.xy / max(d.z, 0.05);
  c += vec3f(1.0, 0.95, 0.88) * 4.5 * smoothstep(0.30, 0.10, abs(q.x + 1.15 + q.y * 0.25))
    * smoothstep(1.9, 0.9, abs(q.y));
  c += vec3f(0.45, 0.68, 1.0) * 2.2 * smoothstep(0.24, 0.05, abs(q.y + 1.35)) * smoothstep(1.8, 0.7, abs(q.x - 0.4));
  c += vec3f(1.0, 0.50, 0.25) * 1.8 * smoothstep(0.7, 0.1, length(q - vec2f(1.4, 0.9)));
  return c;
}
fn color(uv: vec2f) -> vec4f {
  let q = (uv - 0.5) * vec2f(aspect, 1.0);
  let c = cos(z); let s = sin(z); let turn = mat2x2f(c, s, -s, c);
  let far = 1.0 / x; let eye = vec3f(turn * vec2f(0.0, sin(y)) * far, cos(y) * far);
  let ahead = normalize(-eye); let across = vec3f(turn * vec2f(1.0, 0.0), 0.0); let down = cross(ahead, across);
  let way = normalize(ahead * 1.25 + across * q.x + down * q.y);
  var t = (eye.z - HIGH) / -way.z; let end = eye.z / -way.z; let jump = (end - t) / 48.0; var place = eye + way * t;
  for (var i = 0; i < 48; i++) { place = eye + way * t; if (place.z < high(place.xy)) { break; } t += jump; }
  var low = t - jump; var most = t;
  for (var i = 0; i < 6; i++) { let m = 0.5 * (low + most); place = eye + way * m; if (place.z < high(place.xy)) {
      most = m; } else { low = m; } }
  let at = place.xy; let e = 1.0 / size.y; let it = look(at); let h = it.r;
  let slope = vec2f(high(at + vec2f(e, 0.0)) - high(at - vec2f(e, 0.0)), high(at + vec2f(0.0, e))
    - high(at - vec2f(0.0, e))) / (2.0 * e);
  let normal = normalize(vec3f(-slope, 1.0));

  // Which layer, with an edge that is one pixel soft.
  let i = floor(it.g); let f = it.g - i; let soft = clamp(it.b * 0.9 / (size.y * max(x, 0.5)), 0.01, 0.5);
  var base = stratum(i, it.a);
  base = mix(mix(stratum(i - 1.0, it.a), base, smoothstep(-soft, soft, f)), stratum(i + 1.0, it.a),
    smoothstep(1.0 - soft, 1.0 + soft, f));
  let metal = base.a;

  let sun = normalize(vec3f(-0.75, -0.45, 0.6)); var shade = 1.0;
  for (var k = 1; k <= 18; k++) { let d = f32(k) * 0.0035; let p = place + sun * d;
    shade = min(shade, 1.0 - clamp((high(p.xy) - p.z) * 130.0 / (1.0 + d * 60.0), 0.0, 1.0)); }
  var around = 0.0;
  for (var k = 0; k < 8; k++) { let g = f32(k) * 0.7853982; let o = vec2f(cos(g), sin(g));
    around += high(at + o * 0.006) + high(at + o * 0.018); }
  let open = clamp(1.0 - (around / 16.0 - h) * 70.0, 0.15, 1.35);

  let facing = clamp(dot(normal, -way), 0.0, 1.0); let edge = 0.5 * pow(1.0 - facing, 5.0);
  let bounce = room(reflect(way, normal));
  let film = hue(1.4 * facing + chance(i) * 0.7 + it.a * 1.3 + 0.35 * w);
  let shine = mix(vec3f(0.04) + film * 0.10, base.rgb, metal) + edge;
  var light = base.rgb * (1.0 - metal * 0.88) * (vec3f(2.3, 2.1, 1.85) * max(dot(normal, sun), 0.0) * shade
    + vec3f(0.20, 0.26, 0.40) * open);
  light += bounce * shine * mix(0.3, 1.0, shade) * open;
  let half_way = normalize(sun - way);
  light += (mix(vec3f(0.5), base.rgb * 1.6, metal)) * pow(max(dot(normal, half_way), 0.0), 140.0) * shade * 2.5;
  light = (light * (2.51 * light + 0.03)) / (light * (2.43 * light + 0.59) + 0.14);
  return vec4f(pow(clamp(light, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}`;

let flow: Flow = { ...emptyFlow('Opal'), length: LENGTH, width: 1920, height: 1080 };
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

const same = { keep: 1, zoom: 1 };
const mouse = add('mouse', 'Mouse');
const time = add('time', 'Time');
const close = add(
  'formula',
  'How close',
  { code: `x = 1.95 - 0.6 * cos(t * 6.2831853 / ${LENGTH / 2}) + 0.15 * sin(t * 6.2831853 / ${LENGTH})` },
  [time],
);
const under = add('formula', 'Where the mouse is in the paint', { code: 'x = a / (b * 1.25)\ny = a2 / (b * 1.25)' }, [
  mouse,
  close,
]);
const hand = add('smooth', 'Hand', { rise: 0.08, fall: 0.08 }, [under]);
const late = add('smooth', 'Hand, a moment ago', { rise: 0.1, fall: 0.1 }, [hand]);
const spinBefore = add('feedback', 'Spin before', same);
const wide = add('blur', 'Spin from afar', { size: 0.045 }, [spinBefore]);
const water = add('shader', 'Flow', { code: FLOW, x: 0.55 }, [spinBefore, wide]);
const spin = add('shader', 'Spin', { code: SPIN, x: 0 }, [spinBefore, water]);
[
  [hand, 0, 'x'],
  [hand, 1, 'y'],
  [late, 0, 'z'],
  [late, 1, 'w'],
].forEach(([node, channel, key]) => drive(spin, key as string, node as number, channel as number));
wire(spin, spinBefore, 0);
const inkBefore = add('feedback', 'Ink before', same);
const ink = add('shader', 'Ink', { code: INK, x: 0.25 }, [inkBefore, water]);
wire(ink, inkBefore, 0);
const relief = add('shader', 'Strata', { code: RELIEF, x: 34, y: 1, z: 1 }, [ink]);
const light = add('shader', 'Light', { code: LIGHT, x: 0, y: 0.5, z: 0, w: 0 }, [relief]);
drive(light, 'x', close, 0);
keys(light, 'y', [
  [0, 0.25],
  [30, 0.8],
  [55, 0.35],
  [85, 0.75],
  [120, 0.25],
]);
keys(light, 'z', [
  [0, -0.25],
  [60, 0.35],
  [120, -0.25],
]);
keys(light, 'w', [
  [0, 0],
  [40, 0],
  [65, 1],
  [95, 1],
  [120, 0],
]);
const glow = add('blur', 'Glow', { size: 0.03, glow: 0.14 }, [light]);
const corners = add('style', 'Dark corners', { how: 'Dark corners', amount: 0.75 }, [glow]);
const grain = add('style', 'Grain', { how: 'Grain', size: 1, amount: 0.05 }, [corners]);
add('screen', 'Screen', {}, [grain]);
add('record', 'Record', {}, [grain]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync('public/examples/opal.yggf', `${JSON.stringify(flow, null, 1)}\n`);
