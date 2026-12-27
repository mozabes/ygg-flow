/**
 * Writes "Tremor": dark sand on a pale plate that the music shakes. The sand leaves what moves and gathers where the
 * plate is still. Run it with `node --experimental-strip-types scripts/tremor.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Ease, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

/**
 * The sand is a grid of small piles, in the top left of its image. Red and green are where the top grain lies in its
 * cell, blue is how
 * many grains the pile has, and alpha says which grain is on top: its tone, its size and the way it hops all come from
 * that number.
 */
const GRID = `fn grid() -> vec2f { let rows = min(640.0, size.y - 1.0); return vec2f(floor(rows * aspect), rows); }
fn chance(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z); }
`;

const CHOICE = `// Four numbers that the notes choose, as bars beside each other, for Figure to read.
fn color(uv: vec2f) -> vec4f { return vec4f(vec3f(vec4f(x, y, z, w)[i32(uv.x * 4.0) % 4]), 1.0); }`;

const FIGURE = `// How far each place of the plate swings. The sand will gather in the dark lines, which stay still.
// a has what the notes chose: how the long fronts lean, how the ones that cross them lean, how fine the figure is, and
// how strong the crossing is.
// x is how far the figure has drifted, y and z are the finger, and w is whether it touches.
fn choice(i: f32) -> f32 { return a(vec2f((i + 0.5) / 4.0, 0.5)).r; }
fn swing(at: vec2f) -> f32 {
  // The plate isn't even, so no line is straight and no two sides are alike.
  let turn = 5.0 * choice(1.0) - 4.0 * choice(2.0);
  let p = at + 0.08 * vec2f(sin(at.y * 3.3 + at.x * 1.1 + turn) + 0.5 * sin(at.y * 6.1 - at.x * 2.3 + x),
    sin(at.x * 2.7 - at.y * 0.8 + 2.1 - turn) + 0.5 * sin(at.x * 5.3 + at.y * 3.1 - x));
  let lean = 0.1 + 3.6 * choice(0.0); let other = lean + 0.9 + 1.4 * choice(1.0); let fine = 21.0 + 21.0 * choice(2.0);
  // Each front comes from a place outside of the plate, and turns around the middle of it when the notes change.
  let one = length(p - 1.35 * vec2f(cos(lean), sin(lean))) - 1.35;
  let two = length(p - 1.1 * vec2f(cos(other), sin(other))) - 1.1;
  return sin(one * fine + x) + max(0.12 + 0.95 * choice(3.0), 0.05) * sin(two * fine * 0.55 - x + 1.0) + 0.3
    * sin((p.x * cos(lean + 0.8) + p.y * sin(lean + 0.8)) * fine * 0.31 + x * 2.0 + 2.0);
}
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let p = (uv - 0.5) * wide; let finger = vec2f(y, z) * wide;
  let far = length(p - finger);
  // A finger holds the plate still where it is, so a line has to go through there.
  var it = swing(p) - w * swing(finger) * exp(-far * far / 0.05);
  it *= 1.0 - w * (1.0 - smoothstep(0.01, 0.10, far));
  return vec4f(vec3f(min(abs(it) * 0.6, 1.5)), 1.0);
}`;

const PUSH = `// Which way the plate drives the sand: red is across and green is down, with the middle for no way at
// all. Blue is how hard it shakes, and alpha the figure.
// a is the figure, and b how high the sand lies. x is how strongly the plate shakes, and y how much it throws.
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let e = 0.004; let r = vec2f(e / aspect, 0.0); let d = vec2f(0.0, e);
  let here = a(uv).r;
  let slope = vec2f(a(uv + r).r - a(uv - r).r, a(uv + d).r - a(uv - d).r) / (2.0 * e);
  let steep = vec2f(b(uv + r).r - b(uv - r).r, b(uv + d).r - b(uv - d).r) / (2.0 * e);
  // How far the nearest line is, about. Going by that, sand comes straight to it and doesn't slide along it into heaps.
  let far = here / (length(slope) + 2.0);
  var way = -slope / (length(slope) + 0.6) * far / (far + 0.008) * 0.26 * x;
  // A pile that is too high slides apart.
  way -= steep / (length(steep) + 40.0) * smoothstep(0.9, 2.8, b(uv).r) * 0.2 * (x + 0.6 * y);
  return vec4f(0.5 + way, min(here, 1.0) * x, here);
}`;

const SAND = `// Moves each grain. A grain that leaves its cell joins the pile where it lands, so none is ever made or
// lost.
// a is the sand before, and b is the push. x is how hard the kick throws, and y is another number for each kick.
${GRID}
var<private> passed: f32;
struct Grain { at: vec2f, many: f32, which: f32 }
fn grain(cell: vec2f) -> Grain {
  let it = a((cell + 0.5) / size) + 0.0008;
  return Grain(cell + round(it.rg * 512.0) / 512.0, round(it.b), it.a);
}
fn moved(it: Grain) -> vec2f {
  let full = grid(); let push = b(it.at / full); var way = push.rg - 0.5;
  // Each grain wanders in its own way, more where the plate swings more.
  let g = it.which * 6.2831853;
  way += vec2f(sin(time * 4.1 + g * 37.0) + sin(time * 7.3 + g * 11.0), cos(time * 3.7 + g * 23.0)
    + cos(time * 6.7 + g * 5.0)) * 0.036 * push.b;
  let turn = 6.2831853 * fract(it.which * 91.7 + y * 7.0);
  way += vec2f(cos(turn), sin(turn)) * x * x * 0.62 * pow(fract(it.which * 41.3 + y * 3.0), 2.0)
    * (0.35 + 0.65 * min(push.b * 1.5, 1.0));
  way *= full.y * passed; way *= min(1.0, 2.95 / max(length(way), 1e-5));
  let to = it.at + way;
  return clamp(abs(to), vec2f(0.0), full - 0.002);
}
fn color(uv: vec2f) -> vec4f {
  let cell = floor(uv * size); let full = grid(); let last = size - 1.0;
  // The last pixel remembers the time, so that sand is as fast on every screen.
  let clock = a((last + 0.5) / size) + 0.0008; passed = time - round(clock.r) - clock.g;
  if (passed < 0.0 || passed > 0.1) { passed = 1.0 / 60.0; }
  if (all(cell == last)) { return vec4f(floor(time), fract(time), 0.0, 1.0); }
  if (any(cell >= full)) { return vec4f(0.0); }
  if (clock.a < 0.5) {
    // It begins as if the plate had been played before.
    let still = 1.0 - smoothstep(0.02, 0.27, b((cell + 0.5) / full).a);
    let many = floor(still * 3.8 * chance(cell + 7.0) + 0.03 + 0.75 * still + 0.22 * chance(cell + 3.0));
    return vec4f(chance(cell + 11.0), chance(cell + 23.0), many, chance(cell + 41.0));
  }
  let me = grain(cell); var many = me.many; var at = me.at; var which = me.which;
  if (many > 0.5) {
    at = moved(me);
    if (any(floor(at) != cell)) { many -= 1.0;
      at = cell + vec2f(chance(cell + many * 3.7), chance(cell.yx + many * 5.3));
      which = chance(cell + many * 9.1 + which * 50.0); }
  }
  for (var j = -3; j <= 3; j++) { for (var i = -3; i <= 3; i++) {
    let other = cell + vec2f(f32(i), f32(j));
    if ((i == 0 && j == 0) || any(other < vec2f(0.0)) || any(other >= full)) { continue; }
    let it = grain(other); if (it.many < 0.5) { continue; }
    let to = moved(it);
    if (all(floor(to) == cell)) { many += 1.0; at = to; which = it.which; }
  } }
  return vec4f(round((at - cell) * 512.0) / 512.0, many, which);
}`;

const HEAPS = `// How high the sand lies, in red. Two colors are the same everywhere, and tell Light about the sound:
// green (x) is the hi-hats, and blue (y) how high the kick throws. Alpha is the dust that sand leaves where it has
// lain, from b, the frame before.
${GRID}
fn color(uv: vec2f) -> vec4f {
  let full = grid(); let p = uv * full - 0.5; let i = floor(p); let f = p - i; var sum = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2f(f32(k & 1), f32(k >> 1)); let part = mix(1.0 - f, f, o);
    sum += round(a((clamp(i + o, vec2f(0.0), full - 1.0) + 0.5) / size).b + 0.0008) * part.x * part.y;
  }
  let dust = b(uv).a + 0.0008; let lies = min(sum * 0.5, 1.0);
  return vec4f(sum, x, y, dust + (lies - dust) * select(0.004, 0.012, lies > dust));
}`;

const LIGHT = `// The plate from above, in low light. a is the sand, and b how high it lies, with the sound in its other
// colors.
// x is how close we are, y and z are where, and w is where the light comes from.
${GRID}
fn cloud(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2f(1.0, 0.0)), u.x),
    mix(chance(i + vec2f(0.0, 1.0)), chance(i + 1.0), u.x), u.y);
}
fn high(at: vec2f) -> f32 { let h = b(at).r; return 0.0105 * h / (1.0 + 0.12 * h); }
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let full = grid(); let at = (uv - 0.5) / x + 0.5 + vec2f(y, z); let g = at * full;
  let pixel = full.y / (size.y * x); let it = b(at);
  // the closer we are, the lower the light
  let sun = vec2f(cos(w), sin(w)); let low = mix(0.52, 0.32, smoothstep(1.2, 1.75, x));
  let e = 0.0022; let r = vec2f(e / aspect, 0.0); let d = vec2f(0.0, e); let h = high(at);
  let slope = vec2f(high(at + r) - high(at - r), high(at + d) - high(at - d)) / (2.0 * e);
  let up = normalize(vec3f(-slope, 1.0)); let toward = normalize(vec3f(sun, low));

  // The shadows of the ridges, softer farther away.
  var shade = 1.0; let start = chance(floor(g * 2.0) + 5.0);
  for (var k = 0; k < 18; k++) {
    let step_ = f32(k) + 0.2 + start; let far = 0.0021 * step_ * (1.0 + 0.05 * step_);
    let over = high(at + sun * far / wide) - h - far * low;
    shade = min(shade, 1.0 - clamp(over / (0.0012 + far * 0.16), 0.0, 1.0));
  }
  let lit = max(dot(up, toward), 0.0) / toward.z; let sky = 0.36;

  // Bone: dry, a little uneven, and brighter toward the light.
  let q = (at - 0.5) * wide;
  let bone = mix(vec3f(0.72, 0.655, 0.555), vec3f(0.79, 0.735, 0.64), cloud(q * 3.1 + 9.0) * 0.6 + cloud(q * 11.0)
    * 0.25 + cloud(q * 240.0) * 0.15);
  // A trace of dust where the sand has lain, so the last figures stay for a while.
  let speck = floor(g * 1.7);
  let trace = clamp(it.a, 0.0, 1.0) * (0.13 + 0.50 * step(chance(speck), 0.10 + 0.30 * it.a));
  let side = 1.0 + 0.26 * dot((uv - 0.5) * wide, sun);

  // One vein of cinnabar runs through the plate, and colors the sand that lies on it.
  let vein = abs(q.y + 0.16 * sin(q.x * 2.3 + 0.7) + 0.09 * sin(q.x * 5.1) - 0.42 * q.x + 0.5
    * (cloud(q * 2.7 + 31.0) - 0.5));
  let red = 0.002 + 0.55 * exp(-pow((vein + 0.03 * (cloud(q * 23.0) - 0.5)) / 0.034, 2.0))
    * smoothstep(0.42, 0.68, cloud(q * 1.9 + 4.0));

  // The grains that could reach this place, and their small shadows. Those that hop have theirs farther away.
  let throws = it.b * it.b; let c = floor(g); var near = 9.0; var tone = vec3f(0.0); var cover = 0.0;
  var round_ = vec2f(0.0); var dark = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let cell = c + vec2f(f32(i), f32(j)); if (any(cell < vec2f(0.0)) || any(cell >= full)) { continue; }
    let s = a((cell + 0.5) / size) + 0.0008; if (s.b < 0.5) { continue; }
    let one = fract(s.a * 61.7); let two = fract(s.a * 17.3); var place = cell + s.rg;
    // The finest shiver with the hi-hats.
    let fine = step(one, 0.28); place += fine * it.g * 0.42 * vec2f(cos(two * 40.0), sin(two * 40.0));
    let radius = mix(0.40, 0.72, one) + 0.10 * min(s.b - 1.0, 2.0); let o = g - place;
    // No grain is round, and each lies another way.
    let way = vec2f(cos(one * 50.0), sin(one * 50.0));
    let bent = vec2f(dot(o, way) * mix(0.72, 0.95, two), dot(o, vec2f(-way.y, way.x)) * 1.18);
    let l = max(length(bent), 0.84 * (abs(bent.x) + abs(bent.y)));
    let covers = 1.0 - smoothstep(radius - 0.5 * pixel, radius + 0.5 * pixel, l);
    if (covers > 0.0 && l / radius < near) {
      near = l / radius; cover = max(cover, covers); round_ = o / radius;
      tone = mix(vec3f(0.022, 0.021, 0.022), vec3f(0.075, 0.066, 0.060), two * two);
      if (two > 0.93) { tone = vec3f(0.30, 0.25, 0.19); }
      if (fract(s.a * 7.9) < red) { tone = mix(vec3f(0.60, 0.060, 0.022), vec3f(0.36, 0.030, 0.016), one); }
    }
    let lift = 0.35 + 1.5 * throws * fract(s.a * 29.0);
    dark = max(dark, (1.0 - smoothstep(radius * 0.4, radius * 1.25 + 0.4 * pixel + 0.3 * lift, length(o + sun * lift)))
      * 0.55 / (0.7 + 0.8 * lift));
  } }
  let packed = smoothstep(0.9, 2.6, it.r);
  let ground = mix(bone * (1.0 - trace * vec3f(0.80, 0.86, 0.95)) * (1.0 - dark * (1.0 - packed)),
    vec3f(0.030, 0.028, 0.028), packed);
  let bump = 1.0 + 0.55 * dot(round_, sun) * cover;
  let color = mix(ground, tone * bump, cover);
  let faces = mix(1.0, lit, max(packed, cover * smoothstep(0.3, 1.2, it.r)));
  let light = (vec3f(1.0, 0.955, 0.88) * faces * shade * (1.0 - sky) + vec3f(0.92, 0.90, 0.96) * sky
    * (0.75 + 0.25 * shade)) * side;
  return vec4f(pow(clamp(color * light * 1.12, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}`;

let flow: Flow = { ...emptyFlow('Tremor'), length: LENGTH, width: 1920, height: 1080 };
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
const RANGE = 'From lowest to highest';

const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });

// The kick. The bass has the same pitch, but never comes near the top of the range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const toss = add('envelope', 'Throw', { rise: 0.02, fall: 0.42, curve: 1.6 }, [kick]);
const which = add('count', 'Which kick', { step: 0.618034, until: 1 }, [kick]);
const drumming = add('envelope', 'Drums go on', { rise: 0.2, stay: 0.5, fall: 3, curve: 1 }, [kick]);
const drums = add('smooth', 'Drums', { rise: 0.6, fall: 0.6 }, [drumming]);

const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const bass = add('smooth', 'Bass, softer', { rise: 0.06, fall: 0.4 }, [lowRange]);
const shake = add('formula', 'Shaking', { code: 'x = a * (0.14 + 0.86 * b)\ncalm = 1 - b' }, [bass, drums]);
const calm = add('smooth', 'Calm', { rise: 3, fall: 3.2 }, [shake]);

const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 1100, gain: 2, fall: 0.3 }, [music]);
const chord = add('smooth', 'Chord', { rise: 0.3, fall: 0.6 }, [pitches]);
// Each pitch by its own range, so that a chord stands out from the ones around it. Then three pitches make a note,
// and that is taken to a power, so that a few of them choose the figure.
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
// What each note would choose, and all of them together by how strong they are. Without a sound it is the one in the
// middle.
const WANTS = {
  lean: [0.05, 0.95, 0.55, 0.2, 0.8, 0.4, 1, 0],
  cross: [0.7, 0.2, 1, 0.4, 0, 0.9, 0.5, 0.1],
  fine: [0, 0.35, 0.2, 0.55, 0.45, 0.8, 0.65, 1],
  strong: [0.6, 0.15, 0.9, 0.3, 0.75, 0, 0.5, 0.2],
};
const sum = (by: number[]) => by.map((it, i) => `${it} * a${i + 1}`).join(' + ');
const chosen = add(
  'formula',
  'What they choose',
  {
    code: Object.entries(WANTS)
      .map(([it, by]) => `${it} = (${sum(by)} + 0.01) / (${sum(by.map(() => 1))} + 0.02)`)
      .join('\n'),
  },
  [notes],
);

// The figure holds until the harmony changes. While the drums are out it keeps the last one, so that the sand can come
// to rest.
const turns = add('change', 'How much the notes change', { amount: 1, size: 1 }, [notes]);
const turning = add('channels', 'Together', { how: 'Sum', first: 1, count: 8 }, [turns]);
const counts = add('formula', 'Only with the drums', { code: 'x = a * b * b' }, [turning, drums]);
const changes = add('beat', 'New harmony', { jump: 1.3, gap: 1.8, floor: 1 }, [counts]);
const wait = add('timer', 'Until it is clear', { seconds: 0.3 }, [changes]);
// Farther apart, and a little different in each round of the song.
const round = `t * 6.2831853 / ${LENGTH}`;
const wide = add(
  'formula',
  'Farther apart',
  {
    code: [`0.24 * sin(${round})`, `0.3 * sin(${round} * 2)`, `0.16 * sin(${round} * 3)`, `0.2 * sin(${round})`]
      .map((more, i) => `c${i + 1} = clamp((a${i + 1} - 0.5) * 1.9 + 0.5, 0, 1) + ${more}`)
      .join('\n'),
  },
  [chosen],
);
const held = add('hold', 'Held', {}, [wide, [wait, 1]]);
const sway = add('mix', 'A little sway', { how: 'Blend', amount: 0 }, [held, wide]);
drive(sway, 'amount', drums, 0, 0.07);
const choice = add('spring', 'Choice', { speed: 0.7, bounce: 0.2 }, [sway]);
const drift = add('accumulate', 'Drift', { times: 0.02, wrap: 6.2831853 }, [counts]);

const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissRange = add('overTime', 'Hi-hats, 0 to 1', { how: RANGE, seconds: 12 }, [hiss]);
const shiver = add('smooth', 'Shiver', { rise: 0.01, fall: 0.09 }, [hissRange]);

// Where we look from.
const camera = add(
  'formula',
  'Camera',
  {
    code:
      `close = 1.3 - 0.14 * cos(t * 6.2831853 / 64) + 0.3 * a2\nx = 0.07 * sin(t * 6.2831853 / 128)\n` +
      'y = 0.06 * sin(t * 6.2831853 / 64 + 1)',
  },
  [calm],
);
const mouse = add('mouse', 'Mouse');
const under = add(
  'formula',
  'Finger on the plate',
  { code: 'x = a / (2 * b) + b2\ny = -a2 / (2 * b) + b3\ntouch = min(1, (abs(a) + abs(a2)) * 1000)' },
  [mouse, camera],
);
const finger = add('smooth', 'Finger', { rise: 0.1, fall: 0.1 }, [under]);

const none = { x: 0, y: 0, z: 0, w: 0 };
const choices = add('shader', 'Chosen by the notes', { code: CHOICE, ...none });
['x', 'y', 'z', 'w'].forEach((key, i) => drive(choices, key, choice, i));
const figure = add('shader', 'Figure', { code: FIGURE, ...none }, [choices]);
drive(figure, 'x', drift, 0);
drive(figure, 'y', finger, 0);
drive(figure, 'z', finger, 1);
drive(figure, 'w', finger, 2);

const before = add('feedback', 'Sand before', { keep: 1, zoom: 1 });
const heapsBefore = add('feedback', 'Heaps before', { keep: 1, zoom: 1 });
const heaps = add('shader', 'Heaps', { code: HEAPS, ...none }, [before, heapsBefore]);
wire(heaps, heapsBefore, 0);
drive(heaps, 'x', shiver, 0);
drive(heaps, 'y', toss, 0);
const soft = add('blur', 'Heaps, softer', { size: 0.006 }, [heaps]);
const push = add('shader', 'Push', { code: PUSH, ...none }, [figure, soft]);
drive(push, 'x', shake, 0);
drive(push, 'y', toss, 0);
const sand = add('shader', 'Sand', { code: SAND, ...none }, [before, push]);
drive(sand, 'x', toss, 0);
drive(sand, 'y', which, 0);
wire(sand, before, 0);
const light = add('shader', 'Light', { code: LIGHT, ...none }, [sand, soft]);
drive(light, 'x', camera, 0);
drive(light, 'y', camera, 1);
drive(light, 'z', camera, 2);
keys(light, 'w', [
  [0, 3.7],
  [44, 4.25],
  [90, 3.35],
  [128, 3.7],
]);
add('screen', 'Screen', {}, [light]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [light, music]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync('public/examples/tremor.yggf', `${JSON.stringify(flow, null, 1)}\n`);
