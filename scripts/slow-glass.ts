/**
 * Writes "Slow glass": whoever stands before the camera as sheets of colored glass, each from another moment. Run it
 * with `node --experimental-strip-types scripts/slow-glass.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS, rgb } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

// Most of the picture is made by ordinary nodes. These shaders each do one small thing that no node does.

const FOLDS = `// Your folds and your face, as how thick the glass is. It is only measured against what is around it, so
// a dark room is as good as a bright one.
// a is the camera, and b the camera far out of focus.
fn color(uv: vec2f) -> vec4f { let k = vec3f(0.299, 0.587, 0.114); let it = dot(a(uv).rgb, k);
  let near = dot(b(uv).rgb, k); return vec4f(vec3f(clamp(0.5 + 0.55 * (it - near) / (near + 0.06), 0.0, 1.0)), 1.0); }`;

const TOGETHER = `// Red is the outline, and green the folds. x is 1 when nobody is there, and then the glass is thin.
fn color(uv: vec2f) -> vec4f { return vec4f(a(uv).r, mix(b(uv).r, 0.80, x), 0.0, 1.0); }`;

const SHEET = `// Light goes through one more sheet of colored glass, in the shape of you at some moment. a is the light
// so far, and b the moment.
// x is which color, y how thick, and z how far out of focus.
const COLORS = array<vec3f, 4>(vec3f(0.06, 1.70, 1.45), vec3f(0.03, 0.42, 1.90), vec3f(1.55, 0.42, 0.36),
  vec3f(0.95, 1.05, 0.22));
fn color(uv: vec2f) -> vec4f {
  let it = b(uv); let e = 1.5 / size;
  let steep = max(length(vec2f(b(uv + vec2f(e.x, 0.0)).r - b(uv - vec2f(e.x, 0.0)).r, b(uv + vec2f(0.0, e.y)).r
  - b(uv - vec2f(0.0, e.y)).r)) / 3.0, 0.002);
  let far = (it.r - 0.5) / steep; let soft = 0.8 + z * size.y; let inside = smoothstep(-soft, soft, far);
  // Glass is thicker at its rim.
  let rim = exp(-pow(max(far, 0.0) / (0.006 * size.y), 2.0)) * (1.0 - smoothstep(0.0, 0.01, z));
  let thick = y * inside * (0.16 + 1.9 * pow(1.0 - it.g, 2.0) * (1.0 - smoothstep(0.0, 0.02, z)) + 0.34
    * smoothstep(0.0, 0.02, z) + 0.50 * rim);
  return vec4f(a(uv).rgb * exp(-COLORS[i32(x + 0.5)] * thick), 1.0);
}`;

const PRINT = `// From light to what a screen shows.
fn color(uv: vec2f) -> vec4f { let c = a(uv).rgb;
  return vec4f(pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0); }`;

let flow: Flow = { ...emptyFlow('Slow glass'), length: LENGTH, width: 1920, height: 1080 };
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
    const to =
      it.kind === 'choice' ? it.options.indexOf(value as string) : it.kind === 'color' ? rgb(value as string) : value;
    if (to === -1 && it.kind === 'choice') throw new Error(`${kind}.${key} has no ${value}.`);
    flow = edits.set(flow, id, key, to);
  }
  inputs.forEach((it, i) => it !== null && wire(it, id, i));
  return id;
}
const drive = (to: number, key: string, it: Ref, channel: number, amount = 1) => {
  if (
    edits
      .byId(flow)
      .get(to)!
      .drives.some((d) => d.key === key)
  )
    throw new Error(`${key} of ${to} is driven already.`);
  flow = edits.drive(flow, to, { key, part: 0, from: wireOf(it), channel, amount });
};
const shader = (name: string, code: string, inputs: (Ref | null)[] = [], x = 0) =>
  add('shader', name, { code, x, y: 0, z: 0, w: 0 }, inputs);
const heightOf = (node: Flow['nodes'][number]) => {
  const { inputs, outputs } = portsOf(edits.byId(flow), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
};
/** Folds all nodes that were added since the last group into one. */
let grouped = 0;
function group(name: string) {
  const ids = flow.nodes.filter((it) => it.id > grouped).map((it) => it.id);
  const [next, id] = edits.group(flow, new Set(ids), name);
  flow = next;
  flow = edits.tidy(flow, id, heightOf);
  grouped = id;
}

// ── The music, measured against what it did in the last seconds, so other songs work too ──
const RANGE = 'From lowest to highest';
const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });
// The bass has the same pitch as the kick, but never comes near the top of the range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const flash = add('envelope', 'A ring for each kick', { rise: 0.01, stay: 0.02, fall: 0.03, curve: 1 }, [kick]);
const pulse = add('envelope', 'Light for each kick', { rise: 0.02, fall: 0.45, curve: 2 }, [kick]);
const drumming = add('envelope', 'Drums go on', { rise: 0.02, stay: 1.1, fall: 0.5, curve: 1 }, [kick]);
const quiet = add('formula', 'Quiet', { code: 'x = 1 - a' }, [drumming]);
// Looking further back at the speed of time itself is looking at a moment that stands still. A kick lets go of it.
const standing = add('accumulate', 'Time that stands still', { times: 0.85 }, [quiet, kick]);
const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const slowBass = add('smooth', 'Bass, slower', { rise: 0.45, fall: 0.7 }, [lowRange]);
const bass = add('overTime', 'Bass, slower, 0 to 1', { how: RANGE, seconds: 10 }, [slowBass]);
const reach = add('formula', 'How far back', { code: 'x = min(4.2, 0.6 + 1.8 * a + b)' }, [bass, standing]);
const back = add('smooth', 'Seconds back', { rise: 0.05, fall: 0.12 }, [reach]);
// When the harmony changes, time lies another way. The notes of the last moment are held against those of the last
// seconds.
const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 1100, gain: 2, fall: 0.3 }, [music]);
const pitchesSlow = add('smooth', 'Pitches, slower', { rise: 0.4, fall: 1.5 }, [pitches]);
const top = add('channels', 'Strongest pitch', { how: 'Largest', first: 1, count: 24 }, [pitchesSlow]);
const each = (line: (i: number) => string) => Array.from({ length: 24 }, (_, i) => line(i + 1));
const notes = add('formula', 'Notes', { code: each((i) => `n${i} = a${i} / max(b, 0.02)`).join('\n') }, [pitches, top]);
const nowNotes = add('smooth', 'Notes now', { rise: 0.8, fall: 0.8 }, [notes]);
const lateNotes = add('smooth', 'Notes of the last seconds', { rise: 2.5, fall: 2.5 }, [notes]);
const turning = add(
  'formula',
  'How different they are',
  { code: `x = (${each((i) => `abs(a${i} - b${i})`).join(' + ')}) / 6` },
  [nowNotes, lateNotes],
);
const harmony = add('beat', 'New harmony', { jump: 1.3, gap: 2.4, floor: 0.1 }, [turning]);
// It changes about every four seconds here, which leaves no time to see how time lies.
const turns = add('someEvents', 'Every other one', { every: 2 }, [harmony]);
const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissRange = add('overTime', 'Hi-hats, 0 to 1', { how: RANGE, seconds: 12 }, [hiss]);
const hat = add('beat', 'Hi-hat', { jump: 1.2, gap: 0.09, floor: 0.2 }, [hissRange]);
const slip = add('envelope', 'Slip', { rise: 0.01, fall: 0.14, curve: 1.5 }, [hat]);
// Each instrument has hold of one sheet of you, on a spring. A sheet grows as it goes aside, so its own edges stay out
// of the picture.
// Without drums they all slide back into one person.
const together = add('smooth', 'Apart with drums', { rise: 0.5, fall: 1.6 }, [drumming]);
const beats = add('count', 'Kicks', { until: 2, step: 1 }, [kick]);
const kicked = add(
  'formula',
  'Where the kick throws it',
  { code: 'x = (0.10 + 0.30 * abs(a - 0.5) + 0.16 * (a - 0.5)) * b\ny = -0.05 * b\nz = 1 + 0.20 * b' },
  [beats, together],
);
const jump = add('spring', 'Yellow, on a spring', { speed: 2.4, bounce: 0.55 }, [kicked]);
const swell = add('formula', 'How large the bass makes it', { code: 'x = 1 + (0.20 + 0.28 * a) * b\ny = -0.34 * b' }, [
  bass,
  together,
]);
const grown = add('spring', 'Green, on a spring', { speed: 1.1, bounce: 0.35 }, [swell]);
const chords = add('count', 'Harmonies so far', { until: 4, step: 1 }, [harmony]);
const leans = add(
  'formula',
  'Which way the harmony leans it',
  {
    code:
      'x = 14 * sin(a * 2.2 + 0.7) * b\n' +
      'y = 0.55 * cos(a * 2.2 + 0.4) * b\n' +
      'z = 10 + 32 * sin(a * 1.9)\n' +
      'w = 1 + 0.32 * b\n' +
      'v = -0.25 * b',
  },
  [chords, together],
);
const lean = add('spring', 'Blue, on a spring', { speed: 0.7, bounce: 0.45 }, [leans]);
const flicks = add(
  'formula',
  'How the hi-hats shake it',
  { code: 'x = 0.05 * a * (1 - 2 * abs(sin(t * 3.7)))\ny = -0.035 * a' },
  [slip],
);
group('Music');

// ── You: a soft outline from the camera, whose own picture is never shown ──
const camera = add('camera', 'Camera, as a mirror', { fit: 'Fill', mirror: 1 });
const people = add('people', 'Where people are', { keep: 'White where they are', soft: 0.3 }, [camera]);
// It comes at once and goes a little later, which hides the flicker, and nobody who keeps moving can fade.
const youBefore = add('feedback', 'You, just before', { keep: 0.86, zoom: 1 });
const steady = add('blend', 'You, without flicker', { mode: 'Lighter', amount: 1 }, [youBefore, people]);
wire(steady, youBefore, 0);
// How much of a person there is, measured in three places of a very soft copy.
const softest = add('blur', 'Very soft', { size: 0.2 }, [people]);
const spots = [-0.5, 0, 0.5].map((x, i) => add('sample', ['Left', 'Middle', 'Right'][i], { x, y: -0.4 }, [softest]));
const most = add('math', 'Most of the two', { does: 'Larger' }, [spots[0], spots[1]]);
const most3 = add('math', 'Most of all', { does: 'Larger' }, [most, spots[2]]);
const someone = add('remap', 'Is somebody there', { fromLow: 0.015, fromHigh: 0.06, toLow: 1, toHigh: 0 }, [most3]);
const alone = add('smooth', 'Nobody there', { rise: 1.5, fall: 0.25 }, [someone]);
// With nobody there, slow shapes of its own drift through the glass.
const drift = add('noise', 'Slow shapes', { scale: 1.5, speed: 0.34, detail: 1, seed: 4 });
const shapes = add('threshold', 'With a clear edge', { level: 0.6, soft: 0.16 }, [drift]);
// Somebody too far away to be found still stirs the glass by moving.
const moves = add('blur', 'Its soft shape', { size: 0.05 }, [
  add('movement', 'Whatever moves', { least: 0.07, seconds: 0.12, smooth: 0, show: 'White where it moves' }, [camera]),
]);
const trailBefore = add('feedback', 'Where it moved', { keep: 0.93, zoom: 1.01 });
const trail = add('blend', 'It lasts a while', { mode: 'Lighter', amount: 1 }, [trailBefore, moves]);
wire(trail, trailBefore, 0);
const stirred = add('blend', 'Shapes, and what moves', { mode: 'Add', amount: 1 }, [shapes, trail]);
const mouse = add('mouse', 'Mouse');
const hand = add('smooth', 'Hand', { rise: 0.04, fall: 0.04 }, [mouse]);
const speed = add('change', 'How fast it moves', { amount: 0.6, size: 1 }, [hand]);
const strokes = add('channels', 'In any direction', { how: 'Largest', first: 1, count: 2 }, [speed]);
const press = add('remap', 'From still to moving', { fromLow: 0.03, fromHigh: 0.4, toLow: 0, toHigh: 1 }, [strokes]);
const presses = add('smooth', 'Brush', { rise: 0.02, fall: 0.35 }, [press]);
const brush = add('flat', 'Where the mouse stirs', {
  shape: 'Circle',
  size: 0.24,
  soft: 0.16,
  color: '#ffffff',
  x: 0,
  y: 0,
});
drive(brush, 'x', hand, 0, 1.7778);
drive(brush, 'y', hand, 1, 1);
const all = add('layers', 'You, the shapes and the mouse', { mode: 'Lighter', first: 1, second: 0, third: 0 }, [
  steady,
  stirred,
  brush,
]);
drive(all, 'second', alone, 0);
drive(all, 'third', presses, 0);
const outline = add('blur', 'Soft outline', { size: 0.022 }, [all]);
const folds = shader('Folds and face', FOLDS, [
  add('blur', 'A little softer', { size: 0.018 }, [camera]),
  add('blur', 'Far out of focus', { size: 0.12 }, [camera]),
]);
const now = shader('You, now', TOGETHER, [outline, folds]);
drive(now, 'x', alone, 0);
// What is remembered is small and has only so many frames a second. A much softer edge hides both, and Sheet makes it
// sharp again.
const softer = shader('You, to remember', TOGETHER, [add('blur', 'Softer outline', { size: 0.05 }, [all]), folds]);
drive(softer, 'x', alone, 0);
group('You');

// ── Time: how old each place is. Even its darkest place is some time ago, as the first sheet is already now ──
const old = { from: '#808080', middle: '#b4b4b4', to: '#f0f0f0' };
const across = add('gradient', 'Across', { shape: 'Straight', angle: 60, ...old });
const rings = add('gradient', 'In rings', { shape: 'Round', ...old });
const around = add('gradient', 'Around', { shape: 'Around', angle: 90, repeat: 2, ...old });
const spiral = add('warp', 'In a spiral', { how: 'Swirl', amount: 0.8, scale: 4, speed: 0 }, [around]);
const layout = add('scenes', 'How time lies', { scene: 1, how: 'Fade', seconds: 3, keys: 0 }, [
  across,
  rings,
  spiral,
  null,
  null,
  null,
  null,
  null,
  turns,
]);
const ring = add('flat', 'A small ring', { shape: 'Circle', size: 0.3, line: 0.06, soft: 0.1, color: '#ffffff' });
const waveBefore = add('feedback', 'A little larger', { keep: 0.985, zoom: 1.055 });
const wave = add('blend', 'Ripples', { mode: 'Lighter', amount: 0 }, [waveBefore, ring]);
wire(wave, waveBefore, 0);
drive(wave, 'amount', flash, 0);
const smoothed = add('blur', 'Without a middle or a seam', { size: 0.1 }, [layout]);
const age = add('blend', 'How old each place is', { mode: 'Add', amount: 0.16 }, [
  smoothed,
  add('blur', 'Soft ripples', { size: 0.03 }, [wave]),
]);
group('Time');

// ── Moments: you, some time ago. Each looks further back than the one before ──
const moments = [
  ['A moment ago', 0.22],
  ['Before that', 0.55],
  ['Long ago', 1.0],
].map(([name, share]) => {
  const it = add(
    'frames',
    name as string,
    { how: 'By an image', back: 0, seconds: 4.5, rate: '30', size: 'A quarter' },
    [softer, age],
  );
  drive(it, 'back', back, 0, share as number);
  return it;
});
group('Moments');

// ── Glass: light from one side goes through all of them ──
const light = add('gradient', 'Light from one side', {
  shape: 'Straight',
  angle: 0,
  from: '#fff4dc',
  middle: '#f6dcb8',
  to: '#d79f86',
});
let through: number = light;
const sheet = (name: string, of: number, x: number, y: number, z: number) => {
  through = shader(name, SHEET, [through, of], x);
  flow = edits.set(flow, through, 'y', y);
  flow = edits.set(flow, through, 'z', z);
};
// Large shadows of you on the wall behind. They fill the picture, so all of it moves when you do.
const wallNow = add('transform', 'Large, now', { scale: 2.3, x: -0.55, y: -0.5, edges: 'Empty' }, [now]);
const wallOld = add('transform', 'Large, long ago', { scale: 1.75, x: 0.75, y: -0.3, edges: 'Empty' }, [moments[2]]);
const swing = add(
  'formula',
  'Two lamps that swing',
  { code: 'x = 0.30 * sin(t * 0.392699) + 0.14 * a\ny = 0.30 * sin(t * 0.294524 + 2) - 0.14 * a' },
  [pulse],
);
drive(wallNow, 'x', swing, 0);
drive(wallOld, 'x', swing, 1);
sheet('Shadow of now', add('blur', 'Out of focus', { size: 0.02 }, [wallNow]), 1, 0.75, 0.012);
sheet('Shadow of long ago', add('blur', 'Out of focus too', { size: 0.02 }, [wallOld]), 2, 0.75, 0.012);
// The camera cuts you off at the bottom. So the sheets only go down or grow, and that cut never comes into the picture.
const blue = add('transform', 'Blue leans with the harmony', { scale: 0, edges: 'Mirror' }, [moments[2]]);
drive(blue, 'scale', lean, 3);
drive(blue, 'y', lean, 4);
drive(blue, 'turn', lean, 0);
drive(blue, 'x', lean, 1);
const green = add('transform', 'Green swells with the bass', { scale: 0, edges: 'Mirror' }, [moments[1]]);
drive(green, 'scale', grown, 0);
drive(green, 'x', grown, 1);
const yellow = add('transform', 'Yellow jumps with the kick', { scale: 0, edges: 'Mirror' }, [moments[0]]);
drive(yellow, 'scale', jump, 2);
drive(yellow, 'x', jump, 0);
drive(yellow, 'y', jump, 1);
const red = add('transform', 'Red shakes with the hi-hats', { edges: 'Mirror' }, [now]);
drive(red, 'x', flicks, 0);
drive(red, 'y', flicks, 1);
sheet('Blue glass, long ago', blue, 3, 0.75, 0);
sheet('Green glass, before that', green, 2, 0.62, 0);
sheet('Yellow glass, a moment ago', yellow, 1, 1, 0);
sheet('Red glass, now', red, 0, 1, 0);
drive(light, 'angle', lean, 2);
const finished = shader('As a print', PRINT, [through]);
group('Glass');

add('screen', 'Screen', {}, [finished]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [finished, music]);
flow = edits.tidy(flow, undefined, heightOf);
writeFileSync(process.env.SLOW_GLASS_OUT ?? 'public/examples/slow-glass.yggf', `${JSON.stringify(flow, null, 1)}\n`);
