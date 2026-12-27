/**
 * Writes the example projects. Each one is built with the editor's own edits, so it can't have a wire that doesn't fit.
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { Build, type Ref } from '../src/flow/build.ts';
// Opal, Veil and Tremor have scripts of their own, which write their projects when they are imported.
import './opal.ts';
import './veil.ts';
import './tremor.ts';
import './moss.ts';
import './loom.ts';
import './poster.ts';
import './paper.ts';
import './slow-glass.ts';
import './slipstream.ts';
import './undertow.ts';
import './ember.ts';

const list: { file: string; name: string; about: string; picture?: string }[] = [];
function write(file: string, about: string, it: Build) {
  const flow = it.flow;
  writeFileSync(`public/examples/${file}.yggf`, it.toString());
  list.push({
    file: `${file}.yggf`,
    name: flow.name,
    about,
    ...(existsSync(`public/examples/${file}.webp`) && { picture: `${file}.webp` }),
  });
}
const MUSIC = './examples/night-loop.ogg';
mkdirSync('public/examples', { recursive: true });

{
  const it = new Build('Night city', { length: 32 });
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const bands = it.add('spectrum', { bands: 48, low: 45, high: 9000, gain: 1.5, fall: 0.25 }, [music]);
  const smooth = it.add('smooth', { rise: 0.03, fall: 0.25 }, [bands]);
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [low]);
  const pulse = it.add('envelope', { rise: 0.01, fall: 0.4 }, [beat], 'Pulse');
  const grid = it.add(
    'grid',
    { columns: 48, rows: 56, width: 7, depth: 9, raise: 1.9, past: 1, low: '#2438a8', high: '#ff6f91' },
    [smooth],
  );
  const box = it.add('shapes', { shape: 'Box', detail: 3 });
  const towers = it.add('copies', { size: 0.105, stand: true }, [box, grid], 'Towers');
  const film = it.add(
    'render',
    {
      around: 24,
      above: 24,
      distance: 6.4,
      lens: 50,
      lookUp: 0.35,
      light: 60,
      shade: 0.35,
      shine: 0.6,
      color: '#ffffff',
      back: '#070a1a',
    },
    [towers],
  );
  it.keys(film, 'around', [
    [0, -28],
    [16, 34],
    [32, -28],
  ]);
  it.keys(film, 'above', [
    [0, 15],
    [8, 32],
    [16, 20],
    [24, 48],
    [32, 15],
  ]);
  it.drive(film, 'distance', pulse, -0.35);
  const glow = it.add('blur', { size: 0.035, glow: 0.7 }, [film], 'Glow');
  it.drive(glow, 'glow', pulse, 0.9);
  it.add('screen', {}, [glow]);
  it.add('speaker', { volume: 0.7 }, [music]);
  it.add('record', {}, [glow, music]);
  write('night-city', 'Music as a skyline that moves away from you.', it);
}
{
  const it = new Build('Swarm', { length: 32 });
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [low]);
  const pulse = it.add('envelope', { fall: 0.35 }, [beat], 'Pulse');
  const mouse = it.add('mouse');
  const follow = it.add('smooth', { rise: 0.25, fall: 0.25 }, [mouse], 'Follow');
  const start = it.add('scatter', {
    count: 60000,
    shape: 'Sphere',
    width: 2.2,
    size: 0.55,
    vary: 0.8,
    from: '#38d6ff',
    to: '#ff5fa2',
  });
  const push = it.add('push', { swirl: 0.5, wander: 1.4, scale: 1.4, home: 5, drag: 2.4, burst: 1.7 }, [start, beat]);
  it.drive(push, 'wander', pulse, 5);
  const film = it.add('render', { around: 0, above: 12, distance: 4.4, points: 1, back: '#04050c' }, [
    null,
    null,
    push,
  ]);
  it.keys(
    film,
    'around',
    [
      [0, 0],
      [32, 360],
    ],
    'straight',
  );
  it.drive(film, 'above', follow, 35, 1);
  it.drive(film, 'lookUp', follow, 0.4, 0);
  const before = it.add('feedback', { keep: 0.86, zoom: 1.012, turn: 0.15 });
  const both = it.add('blend', { mode: 'Lighter' }, [before, film]);
  it.wire(both, before, 0);
  const glow = it.add('blur', { size: 0.02, glow: 0.55 }, [both], 'Glow');
  it.drive(glow, 'glow', pulse, 0.5);
  it.add('screen', {}, [glow]);
  it.add('speaker', { volume: 0.7 }, [music]);
  write('swarm', '60,000 points that jump with the beat. Move the mouse over the output.', it);
}
{
  const it = new Build('Kaleidoscope', { length: 30 });
  const time = it.add('time', { tempo: 60 });
  const colors = it.add('gradient', { shape: 'Around', from: '#ff4f7b', middle: '#ffb84d', to: '#3a6bff', repeat: 2 });
  it.drive(colors, 'offset', time, 0.08);
  const spots = it.add('noise', { scale: 5, speed: 0.35, detail: 2, contrast: 2.2 });
  const cut = it.add('threshold', { level: 0.62, soft: 0.02 }, [[spots, 0]]);
  const ink = it.add('blend', { mode: 'Multiply' }, [colors, cut], 'Ink');
  const before = it.add('feedback', { keep: 0.965, zoom: 1.022, turn: 0.6 });
  const wave = it.add('wave', { speed: 0.07, low: -1, high: 1 });
  it.drive(before, 'turn', wave, 1.4);
  const both = it.add('blend', { mode: 'Lighter' }, [before, ink]);
  it.wire(both, before, 0);
  const mirrors = it.add('warp', { how: 'Mirrors', amount: 0.1, scale: 8, speed: 0.1 }, [both], 'Mirrors');
  const color = it.add('color', { contrast: 1.15, saturation: 1.15 }, [mirrors]);
  it.add('screen', {}, [color]);
  write('kaleidoscope', 'Two loops of paint: feedback, then mirrors.', it);
}
{
  const it = new Build('Earthquakes today', { length: 40 });
  const rows = it.add(
    'table',
    { from: 'Web address', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.csv', refresh: 300 },
    [],
    'USGS, last day',
  );
  const some = it.add('filter', { column: 'mag', test: 'Is more than', value: '1' }, [rows], 'Above 1');
  const largest = it.add('sort', { column: 'mag', limit: 5 }, [some], 'The largest five');
  const map = {
    x: 'longitude',
    z: 'latitude',
    width: 5.4,
    depth: 2.7,
    range: 'My own range',
    xFrom: -180,
    xTo: 180,
    zFrom: 90,
    zTo: -90,
  };
  const points = it.add(
    'pointsFromTable',
    {
      ...map,
      y: 'mag',
      yFrom: 0,
      yTo: 7,
      sizeBy: 'mag',
      colorBy: 'depth',
      height: 1.3,
      size: 5,
      low: '#ffd166',
      high: '#ff3d6e',
    },
    [some],
  );
  const box = it.add('shapes', { shape: 'Cylinder', width: 0.5, depth: 0.5, detail: 12 });
  const bars = it.add('copies', { size: 0.011, stand: true }, [box, points], 'Bars');
  const land = it.add('table', { from: 'File', file: './examples/land.csv' }, [], 'Land');
  const places = it.add(
    'pointsFromTable',
    { ...map, y: 'none', height: 0, size: 1, low: '#3a4a80', high: '#3a4a80' },
    [land],
    'Places',
  );
  const tile = it.add('shapes', { shape: 'Cylinder', height: 0.2, detail: 6 }, [], 'Tile');
  const ground = it.add('copies', { size: 0.022 }, [tile, places], 'Map');
  const turn = it.add('wave', { speed: 0.025, low: -32, high: 32 }, [], 'Turn');
  const film = it.add(
    'render',
    { around: 0, above: 38, distance: 4.3, lookUp: 0.1, shade: 0.5, color: '#ffffff', back: '#0a0f1f' },
    [bars, ground, points],
  );
  it.drive(film, 'around', turn, 1);
  const top = it.add('sample', { column: 'mag', row: 1 }, [largest], 'Strongest');
  const words = it.add(
    'text',
    { text: 'Strongest in the last day: {1}', size: 0.05, y: -0.82, decimals: 1, color: '#e8ecff' },
    [top],
  );
  const both = it.add('blend', {}, [film, words]);
  it.add('screen', {}, [both]);
  write('earthquakes', 'Live data from the USGS: how strong, how deep and where.', it);
}
{
  copyFileSync('../ygg-animation/samples/showcase/orbits.yggab', 'public/examples/orbits.yggab');
  const it = new Build('Animation in a loop', { length: 24 });
  const orbits = it.add('animation', { file: './examples/orbits.yggab' }, [], 'Orbits');
  const wave = it.add('wave', { speed: 0.125, low: -1, high: 1 });
  const before = it.add('feedback', { keep: 0.94, zoom: 1.03 });
  it.drive(before, 'turn', wave, 2.5);
  const hue = it.add('color', { hue: 4, saturation: 1.03 }, [before], 'Shift the hue');
  const both = it.add('blend', { mode: 'Lighter' }, [hue, orbits]);
  it.wire(both, before, 0);
  const film = it.add('blur', { size: 0.03, glow: 0.35 }, [both], 'Glow');
  it.add('screen', {}, [film]);
  write('animation', 'A ygga file that leaves a trail.', it);
}
{
  const it = new Build('Stars on springs', { length: 30 });
  const time = it.add('time', { tempo: 90 });
  const places = it.add(
    'noise',
    { speed: 2.4, scale: 1, contrast: 2.2, low: -1.1, high: 1.1, channels: 4 },
    [],
    'Places',
  );
  const jump = it.add(
    'hold',
    {},
    [
      [places, 1],
      [time, 1],
    ],
    'A new place each beat',
  );
  const spring = it.add('spring', { speed: 1.4, bounce: 0.8 }, [jump]);
  const mouse = it.add('mouse');
  const follow = it.add('spring', { speed: 2.2, bounce: 0.75 }, [mouse], 'Follow the mouse');
  const star = it.add('flat', { shape: 'Star', size: 0.62, color: '#ffb454' }, [], 'Star');
  const ring = it.add('flat', { shape: 'Polygon', sides: 6, size: 0.5, line: 0.05, color: '#ff4f81' }, [], 'Ring');
  const dot = it.add('flat', { shape: 'Circle', size: 0.3, color: '#5ad1ff' }, [], 'Yours');
  it.drive(star, 'x', spring, 1.4, 0);
  it.drive(star, 'y', spring, 0.7, 1);
  it.drive(star, 'turn', spring, 160, 0);
  it.drive(ring, 'x', spring, 1.4, 2);
  it.drive(ring, 'y', spring, 0.7, 3);
  it.drive(ring, 'turn', spring, 120, 2);
  it.drive(dot, 'x', follow, 1.78, 0);
  it.drive(dot, 'y', follow, 1, 1);
  const shapes = it.add('blend', {}, [it.add('blend', {}, [star, ring]), dot], 'All three');
  const before = it.add('feedback', { keep: 0.93, zoom: 0.985 });
  const trail = it.add('color', { hue: -5 }, [before], 'Shift the hue');
  const both = it.add('blend', {}, [trail, shapes], 'With trails');
  it.wire(both, before, 0);
  const dots = it.add('style', { how: 'Dots', size: 13 }, [both]);
  const back = it.add('gradient', { from: '#0b1030', middle: '#161a45', to: '#2a1a4a', angle: 60 });
  it.add('screen', {}, [it.add('blend', { mode: 'Add' }, [back, dots])]);
  write('stars', 'Shapes that spring to a new place each beat. One follows your mouse.', it);
}
{
  const it = new Build('Beat machine', { length: 32 });
  it.add('note', { text: 'Click the squares to change the beat.\nShift+click makes a softer one.' });
  const clock = it.add('time', { tempo: 480 }, [], 'Sixteenths');
  const next: Ref = [clock, 1];
  const drum = it.add('steps', { steps: '1 0 0 0 1 0 0 0 1 0 0 0 1 0 0 1' }, [next], 'Drum steps');
  const hat = it.add('steps', { steps: '0 0 1 0 0 0 1 0 0 0 1 0 0.5 0 1 0.5' }, [next], 'Hiss steps');
  const bass = it.add('steps', { steps: '0.3 0 0.3 0 0 0.3 0 0.7 0.3 0 0.3 0 0 0.8 0 1' }, [next], 'Bass steps');
  const lead = it.add(
    'steps',
    { steps: '0.4 0 0 0.7 0 0 0.9 0 0 0 0.7 0 0 0.4 0 0\n0.4 0 0 0.7 0 0 1 0 0 0.9 0 0 0.7 0 0 0' },
    [next],
    'Melody steps',
  );
  const drumFall = it.add('envelope', { rise: 0, stay: 0.02, fall: 0.22, curve: 2 }, [[drum, 1]], 'Drum');
  const hatFall = it.add('envelope', { rise: 0, stay: 0, fall: 0.07, curve: 2 }, [[hat, 1]], 'Hiss');
  const bassFall = it.add('envelope', { rise: 0.01, stay: 0.06, fall: 0.18, curve: 1 }, [[bass, 1]], 'Bass');
  const leadFall = it.add('envelope', { rise: 0.01, stay: 0.03, fall: 0.4, curve: 2 }, [[lead, 1]], 'Melody');
  const drumTone = it.add('tone', { shape: 'Soft', note: 24, volume: 0 }, [], 'Drum tone');
  it.drive(drumTone, 'volume', drumFall, 0.85);
  it.drive(drumTone, 'note', drumFall, 30);
  const hiss = it.add('tone', { shape: 'Hiss', volume: 0 }, [], 'Hiss tone');
  it.drive(hiss, 'volume', hatFall, 0.16);
  const thin = it.add('soundFilter', { how: 'High', pitch: 7000 }, [hiss], 'Only the high part');
  // A step is a hit at any height, and its height is the note.
  const bassNote = it.add('hold', {}, [bass, [bass, 1]], 'Bass note');
  const bassTone = it.add('tone', { shape: 'Bright', note: 30, volume: 0 }, [], 'Bass tone');
  it.drive(bassTone, 'note', bassNote, 10);
  it.drive(bassTone, 'volume', bassFall, 0.4);
  const cut = it.add('slider', { value: 700, low: 100, high: 4000 }, [], 'Bass brightness');
  const round = it.add('soundFilter', { how: 'Low', pitch: 0, ring: 0.7 }, [bassTone], 'Round it off');
  it.drive(round, 'pitch', cut, 1);
  const leadNote = it.add('hold', {}, [lead, [lead, 1]], 'Melody note');
  const leadTone = it.add('tone', { shape: 'Hollow', note: 57, volume: 0 }, [], 'Melody tone');
  it.drive(leadTone, 'note', leadNote, 20);
  it.drive(leadTone, 'volume', leadFall, 0.22);
  const back = it.add('echo', { seconds: 0.375, keep: 0.5, amount: 0.5 }, [leadTone]);
  const all = it.add(
    'math',
    { does: 'A + B' },
    [
      it.add('math', { does: 'A + B' }, [drumTone, thin], 'Drums'),
      it.add('math', { does: 'A + B' }, [round, back], 'Notes'),
    ],
    'All of it',
  );
  it.add('speaker', {}, [all]);

  const rings = it.add(
    'pattern',
    { shape: 'Rings', size: 0.16, share: 0.3, speed: 2, back: '#0c0a1f', front: '#38206b' },
    [],
    'Rings',
  );
  it.drive(rings, 'share', drumFall, 0.5);
  const star = it.add('flat', { shape: 'Star', sides: 8, size: 0.3, color: '#ffb454' }, [], 'Drum star');
  it.drive(star, 'size', drumFall, 0.55);
  it.drive(star, 'turn', [clock, 0], 6, 1);
  const hoop = it.add('flat', { shape: 'Polygon', sides: 6, size: 0.9, line: 0.02, color: '#ff4f81' }, [], 'Bass hoop');
  it.drive(hoop, 'line', bassFall, 0.09);
  it.drive(hoop, 'turn', bassNote, 60);
  const dot = it.add('flat', { shape: 'Circle', size: 0.12, x: -1.2, y: -0.62, color: '#5ad1ff' }, [], 'Melody dot');
  it.drive(dot, 'size', leadFall, 0.12);
  const glide = it.add('spring', { speed: 3, bounce: 0.6 }, [leadNote]);
  it.drive(dot, 'x', glide, 2.6);
  it.drive(dot, 'y', glide, 1.2);
  const picture = it.add('layers', {}, [rings, hoop, star, dot]);
  const light = it.add('rays', { length: 0.5, strength: 0.9, cut: 0.45 }, [picture]);
  it.add('screen', {}, [light]);
  it.add('record', {}, [light, all]);
  write('beat-machine', 'Drums, bass and melody, all made of nodes. Click the steps to change them.', it);
}
{
  const it = new Build('Coral', { length: 60 });
  it.add('note', { text: 'Move the mouse over the output: it grows where you are.' });
  const mouse = it.add('mouse');
  const follow = it.add('smooth', { rise: 0.15, fall: 0.15 }, [mouse]);
  const dot = it.add('flat', { shape: 'Circle', size: 0.05, soft: 0.3, color: '#8c8c8c' }, [], 'Where you are');
  it.drive(dot, 'x', follow, 1.78, 0);
  it.drive(dot, 'y', follow, 1, 1);
  const again = it.add('button', {}, [], 'Start again');
  const grow = it.add('grow', { kind: 'Coral', speed: 12, low: '#000000', high: '#ffffff' }, [dot, [again, 1]]);
  const soft = it.add('blur', { size: 0.012 }, [grow], 'Depth');
  const colors = it.add('recolor', { one: '#050a1e', two: '#0f4c81', three: '#ff6f61', four: '#ffe8c2' }, [soft]);
  const wave = it.add('wave', { speed: 0.04, low: -0.25, high: 0.25 });
  it.drive(colors, 'offset', wave, 1);
  const lines = it.add('edges', { strength: 1.5, over: 1, color: '#fff3dc' }, [colors]);
  it.add('screen', {}, [lines]);
  write('coral', 'Two liquids that react and grow. It grows where your mouse is.', it);
}
{
  const it = new Build('Butterfly', { length: 60 });
  const speed = it.add('slider', { value: 0.6, low: 0, high: 3 }, [], 'Speed');
  const path = it.add('attractor', {
    which: 'Butterfly',
    count: 40000,
    speed: 0,
    width: 3,
    size: 0.45,
    low: '#3056ff',
    high: '#ff7a4d',
  });
  it.drive(path, 'speed', speed, 1);
  const time = it.add('time');
  const film = it.add('render', { around: 20, above: 8, distance: 3.6, points: 0.9, back: '#04050c' }, [
    null,
    null,
    path,
  ]);
  it.drive(film, 'around', time, 8);
  const before = it.add('feedback', { keep: 0.86, zoom: 1 });
  const both = it.add('blend', { mode: 'Lighter' }, [before, film], 'With trails');
  it.wire(both, before, 0);
  const glow = it.add('blur', { size: 0.03, glow: 0.7 }, [both], 'Glow');
  it.add('screen', {}, [glow]);
  write('butterfly', '40,000 points on a path that never repeats.', it);
}
{
  const it = new Build('Ribbons', { length: 60 });
  const start = it.add('scatter', { count: 140, shape: 'Ball', width: 2, vary: 0.6, from: '#ff5d8f', to: '#5ad1ff' });
  const scare = it.add('button', {}, [], 'Scare them');
  const birds = it.add('flock', { speed: 1.6, reach: 0.9, room: 2.7, gather: 0.6, apart: 1.4 }, [start, [scare, 1]]);
  const trails = it.add('trails', { length: 60, every: 2, shrink: 1 }, [birds]);
  const tubes = it.add('tube', { count: 140, width: 0.04, sides: 6 }, [trails], 'A tube for each');
  const turn = it.add('time');
  const film = it.add('render', { above: 18, distance: 4.4, shade: 0.35, shine: 0.7, back: '#0b0d1a' }, [tubes]);
  it.drive(film, 'around', turn, 5);
  const glow = it.add('blur', { size: 0.025, glow: 0.35 }, [film], 'Glow');
  it.add('screen', {}, [glow]);
  write('ribbons', 'A flock of 140, and a tube along each path. Press the button to scare them.', it);
}
{
  const it = new Build('Constellation', { length: 60 });
  const start = it.add('scatter', { count: 700, shape: 'Ball', width: 3.4, from: '#8fb7ff', to: '#ffd6a5', size: 1 });
  const drift = it.add('push', { swirl: 0.25, wander: 0.8, home: 0.6, drag: 1.2 }, [start]);
  const links = it.add('links', { reach: 0.34, most: 4, width: 0.004, color: '#5f86ff' }, [drift]);
  const ball = it.add('shapes', { shape: 'Ball', width: 1.1, height: 1.1, depth: 1.1, detail: 12 });
  const bent = it.add('deform', { how: 'Noise', amount: 0.35 }, [ball]);
  const wires = it.add('wireframe', { width: 0.006 }, [bent]);
  const turned = it.add('moveMesh', {}, [wires], 'Turn it');
  const time = it.add('time');
  it.drive(turned, 'turnY', time, -24);
  it.drive(turned, 'turnX', time, 9);
  const film = it.add(
    'render',
    { distance: 3.6, above: 12, points: 1.4, shade: 0.8, color: '#ff9e7a', back: '#050713' },
    [links, turned, drift],
  );
  it.drive(film, 'around', time, 4);
  const glow = it.add('blur', { size: 0.02, glow: 0.8 }, [film], 'Glow');
  it.add('screen', {}, [glow]);
  write('constellation', 'Lines between points that come near, around a wire ball.', it);
}
{
  const it = new Build('Stained glass', { length: 60 });
  it.add('note', {
    text:
      'Drag the pad and the sliders, and press the button. With nothing selected, the settings show ' +
      'them all together.',
  });
  const sun = it.add('pad', { x: 0.3, y: 0.4 }, [], 'Where the sun is');
  const size = it.add('slider', { value: 6, low: 2, high: 20 }, [], 'Size of the glass');
  const strength = it.add('slider', { value: 1.4, low: 0, high: 4 }, [], 'Sunlight');
  const kick = it.add('button', {}, [], 'Shake');
  const move = it.add('spring', { speed: 1, bounce: 0.5 }, [sun], 'Slowly there');
  const shake = it.add('envelope', { rise: 0.02, stay: 0, fall: 1.2, curve: 2 }, [[kick, 1]]);
  const glass = it.add('cells', {
    how: 'Colors',
    scale: 0.5,
    speed: 0.25,
    width: 0.045,
    low: '#0d3b8c',
    high: '#ff5c7a',
  });
  it.drive(glass, 'scale', size, 1);
  const hues = it.add('noise', { scale: 1.2, speed: 0.15, color: true, contrast: 1.6 }, [], 'More colors');
  const mixed = it.add('blend', { mode: 'Screen', amount: 0.45 }, [
    glass,
    it.add('blend', { mode: 'Multiply' }, [hues, glass], 'Only in the glass'),
  ]);
  const bent = it.add('warp', { how: 'Waves', amount: 0, scale: 5, speed: 3 }, [mixed], 'Shaken');
  it.drive(bent, 'amount', shake, 0.25);
  const light = it.add('rays', { length: 0.75, strength: 0, cut: 0.35 }, [bent]);
  it.drive(light, 'strength', strength, 1);
  it.drive(light, 'x', move, 1.78, 0);
  it.drive(light, 'y', move, 1, 1);
  it.add('screen', {}, [it.add('style', { how: 'Dark corners', amount: 0.8 }, [light])]);
  write('stained-glass', 'A pad, sliders and a button to play it by hand.', it);
}
{
  const it = new Build('Your camera', { length: 60 });
  it.add('note', { text: 'It asks for your camera. Nothing leaves this page.' });
  const camera = it.add('camera', { fit: 'Fill' });
  const time = it.add('time', { tempo: 15 });
  const slices = it.add(
    'scan',
    { way: 'Across', seconds: 5, line: 0.004, color: '#ff4f81' },
    [camera],
    'Move while the line passes',
  );
  const lines = it.add('edges', { strength: 3 }, [camera]);
  const before = it.add('feedback', { keep: 0.92, zoom: 1.02 });
  const both = it.add('blend', { mode: 'Lighter' }, [before, lines], 'Lines with trails');
  it.wire(both, before, 0);
  const neon = it.add('recolor', { one: '#05030f', two: '#3a1078', three: '#ff3e8a', four: '#fff1b8' }, [both], 'Neon');
  const dots = it.add('style', { how: 'Dots', size: 11 }, [camera]);
  const heat = it.add('recolor', { repeat: 1.6 }, [camera], 'Heat');
  const which = it.add('count', {}, [[time, 1]], 'The next look');
  const looks = it.add('switch', { which: 1 }, [slices, neon, dots, heat], 'Four looks');
  it.drive(looks, 'which', which, 1);
  it.add('screen', {}, [looks]);
  write('camera', 'Four looks at you, one after the other. It asks for your camera.', it);
}
{
  const it = new Build('Living room', { length: 32 });
  it.add('note', {
    text: 'The room is one ygga file. The graph makes the picture on the television, and moves the speaker.',
  });
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const bands = it.add('spectrum', { bands: 20, low: 45, high: 9000, gain: 1.5, fall: 0.2 }, [music]);
  const smooth = it.add('smooth', { rise: 0.03, fall: 0.25 }, [bands]);
  const bars = it.add(
    'chart',
    { type: 'Bars', words: false, colors: 'From one to the other', one: '#38d6ff', two: '#ff4f8b', text: 0.05 },
    [null, smooth],
    'Now',
  );
  const past = it.add(
    'chart',
    { type: 'Surface', words: false, one: '#3a6bff', two: '#ffd166', seconds: 4, tilt: 28, text: 0.03 },
    [null, smooth],
    'The last seconds',
  );
  const time = it.add('time', { tempo: 90 });
  it.drive(past, 'turn', time, 9);
  const closer = it.add('transform', { scale: 1.7 }, [past], 'Closer');
  const some = it.add('someEvents', { every: 12 }, [[time, 1]], 'Every 12 beats');
  const which = it.add('count', { until: 2 }, [some]);
  const chosen = it.add('switch', { which: 1 }, [bars, closer], 'Channel');
  it.drive(chosen, 'which', which, 1);
  const sky = it.add('gradient', { shape: 'Straight', from: '#0b1030', middle: '#1b1440', to: '#2a1038' });
  const show = it.add('blend', { mode: 'Over' }, [sky, chosen]);
  const old = it.add('style', { how: 'Scan lines', size: 9, amount: 0.35 }, [show], 'Old screen');
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass');
  const push = it.add('remap', { toLow: 94, toHigh: 124 }, [low], 'Push');
  const room = it.add(
    'animation',
    { file: './examples/living-room.yggab', layer: 'woofer', property: 'transform.scale' },
    [push, old],
    'Room',
  );
  const glow = it.add('blur', { size: 0.02, glow: 0.22 }, [room], 'Glow');
  it.add('screen', {}, [glow]);
  it.add('speaker', { volume: 0.7 }, [music]);
  write('living-room', 'A ygga file with a graph inside: its television shows the music, and its speaker moves.', it);
}
{
  const it = new Build('Charts', { length: 32 });
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const bands = it.add('spectrum', { bands: 20, low: 45, high: 9000, gain: 1.5, fall: 0.2 }, [music]);
  const smooth = it.add('smooth', { rise: 0.03, fall: 0.25 }, [bands]);
  const land = it.add(
    'chart',
    { type: 'Surface', words: false, one: '#2b4bff', two: '#ff6f91', seconds: 5, tilt: 24, text: 0.03 },
    [null, smooth],
    'Music as land',
  );
  const time = it.add('time');
  it.drive(land, 'turn', time, 6);
  const middle = it.add('transform', { scale: 1.3, y: 0.3 }, [land], 'In the middle');
  const few = it.add('spectrum', { bands: 5, low: 45, high: 9000, gain: 1.5, fall: 0.3 }, [music], 'Five bands');
  const stream = it.add(
    'chart',
    {
      type: 'Stream',
      colors: 'From one to the other',
      one: '#38d6ff',
      two: '#ff6f91',
      seconds: 8,
      words: false,
      text: 0.05,
    },
    [null, it.add('smooth', { rise: 0.1, fall: 0.5 }, [few])],
    'Bands over time',
  );
  const right = it.add('transform', { scale: 0.36, x: 0.58, y: -0.62 }, [stream], 'On the right');
  const planets = it.add(
    'table',
    { rows: 'planet,size\nJupiter,11.2\nSaturn,9.4\nUranus,4\nNeptune,3.9\nEarth,1' },
    [],
    'Widths, in Earths',
  );
  const bars = it.add(
    'chart',
    { type: 'Bars', sideways: true, colors: 'From one to the other', one: '#ffd166', two: '#ff6f91', text: 0.075 },
    [planets],
    'Planets',
  );
  it.keys(bars, 'share', [
    [0, 0.1],
    [2, 1],
  ]);
  const left = it.add('transform', { scale: 0.36, x: -0.58, y: -0.62 }, [bars], 'On the left');
  const night = it.add('gradient', { shape: 'Round', from: '#1a1f4a', middle: '#0d1028', to: '#06070f' }, [], 'Night');
  const all = it.add('layers', {}, [night, middle, left, right], 'All of it');
  const glow = it.add('blur', { size: 0.02, glow: 0.35 }, [all], 'Glow');
  it.add('screen', {}, [glow]);
  it.add('speaker', { volume: 0.7 }, [music]);
  write('charts', 'Three charts from ygg-charts: two follow the music, and one shows a table.', it);
}
{
  const it = new Build('Mountain badge', { length: 10 });
  const ring = it.add('ellipse', { width: 0.84, height: 0.84 }, [], 'Badge');
  const badge = it.add('fill', { color: '#1c2350' }, [ring], 'Night blue');
  const sun = it.add('ellipse', { width: 0.3, height: 0.3, x: 0.07 }, [], 'Sun');
  it.keys(
    sun,
    'y',
    [
      [0, -0.3],
      [3, 0.3],
    ],
    'slow end',
  );
  const warm = it.add('fill', { color: '#ff8a5c' }, [sun], 'Orange');
  const hills = it.add(
    'path',
    { path: 'M0 60 L22 30 L31 40 L52 8 L72 38 L80 28 L104 60 Z', size: 0.56, y: -0.2 },
    [],
    'Mountains',
  );
  const dark = it.add('fill', { color: '#3d4a94' }, [hills], 'Blue');
  const line = it.add('outline', { color: '#dfe6ff', width: 0.008 }, [dark], 'Pale line');
  const drawn = it.add('trim', {}, [line], 'Draws the line');
  it.keys(drawn, 'end', [
    [0.5, 0],
    [4, 1],
  ]);
  const inside = it.add('shapeLayers', { secondBlend: 'Screen' }, [badge, warm, drawn], 'Inside');
  const edge = it.add('outline', { color: '#ff8a5c', width: 0.014 }, [ring], 'Orange line');
  const part = it.add('trim', { start: 0, end: 0 }, [edge], 'Goes around');
  it.keys(part, 'end', [
    [1, 0],
    [5, 1],
  ]);
  const time = it.add('time');
  it.drive(part, 'shift', time, 0.04);
  const star = it.add('star', { points: 4, inside: 0.28, x: -0.16, y: 0.42 }, [], 'Star');
  it.keys(
    star,
    'size',
    [
      [3.5, 0],
      [4.5, 0.09],
    ],
    'slow end',
  );
  it.drive(star, 'turn', time, 12);
  const all = it.add('shapeLayers', {}, [inside, part, star], 'All of it');
  const back = it.add('gradient', { shape: 'Round', from: '#2a1b3d', middle: '#150f26', to: '#0a0814' }, [], 'Behind');
  const both = it.add('blend', { mode: 'Over' }, [back, all]);
  it.add('screen', {}, [it.add('blur', { size: 0.02, glow: 0.25 }, [both], 'Glow')]);
  write(
    'mountain-badge',
    'Drawn from shapes: outlines that draw themselves, a sun that rises, and layers that blend.',
    it,
  );
}
{
  const it = new Build('Shape shift', { length: 12 });
  const time = it.add('time');
  const disc = it.add(
    'fill',
    { color: '#e4573d' },
    [it.add('ellipse', { width: 0.94, height: 0.94 }, [], 'Disc')],
    'Red',
  );
  const tooth = it.add('ellipse', { width: 0.07, height: 0.07 }, [], 'Hole');
  it.keys(
    tooth,
    'width',
    [
      [0, 0.02],
      [3, 0.09],
      [7, 0.09],
      [10, 0.02],
    ],
    'smooth',
  );
  const holes = it.add('shapeCopies', { how: 'Around a circle', count: 28, radius: 0.42 }, [tooth], 'Around the edge');
  it.drive(holes, 'turn', time, 6);
  const plate = it.add('combine', { how: 'Cut out' }, [disc, holes], 'Disc with holes');
  const one = it.add(
    'fill',
    { color: '#f6ead6' },
    [it.add('words', { text: 'SHAPE', font: 'Anton', size: 0.5 }, [], 'SHAPE')],
    'Cream',
  );
  const two = it.add(
    'fill',
    { color: '#ffd166' },
    [it.add('words', { text: 'SHIFT', font: 'Anton', size: 0.5 }, [], 'SHIFT')],
    'Yellow',
  );
  const word = it.add('morph', {}, [one, two], 'One into the other');
  it.keys(
    word,
    'amount',
    [
      [1, 0],
      [3.5, 1],
      [6.5, 1],
      [9, 0],
    ],
    'smooth',
  );
  const dot = it.add(
    'fill',
    { color: '#1d2a44' },
    [it.add('ellipse', { width: 0.02, height: 0.02 }, [], 'Dot')],
    'Navy',
  );
  const dots = it.add(
    'shapeCopies',
    { how: 'In a grid', count: 34, rows: 16, across: 0.038, up: 0.038, turn: 30 },
    [dot],
    'Many dots',
  );
  const shade = it.add('shapeMask', {}, [dots, word], 'Dots in the word');
  it.keys(
    dots,
    'y',
    [
      [0, -0.75],
      [6, 0.05],
      [12, -0.75],
    ],
    'smooth',
  );
  const all = it.add('shapeLayers', { third: 0.85 }, [plate, word, shade], 'All of it');
  const back = it.add(
    'gradient',
    { shape: 'Straight', from: '#1d2a44', middle: '#1d2a44', to: '#141d31' },
    [],
    'Behind',
  );
  it.add('screen', {}, [it.add('blend', { mode: 'Over' }, [back, all])]);
  write('shape-shift', 'One word turns into another. Made of words, a cut out disc, copies and a mask.', it);
}
{
  const it = new Build('Paper flower', { length: 16 });
  // Everything about one petal. The Repeat makes 30 of it.
  const which = it.add('whichCopy');
  const breath = it.add('wave', { speed: 0.25, low: 0, high: 1 }, [], 'Breath');
  const place = it.add(
    'formula',
    {
      code:
        '# a3 goes around the circle\n' +
        'r = 0.17 + b * 0.13\n' +
        'x = cos(a3 * 6.2832) * r * 1.125\n' +
        'y = sin(a3 * 6.2832) * r * 2',
    },
    [which, breath],
    'Place in the ring',
  );
  const petal = it.add('ellipse', { width: 0.36, height: 0.12 }, [], 'Petal');
  it.drive(petal, 'x', place, 1, 1);
  it.drive(petal, 'y', place, 1, 2);
  it.drive(petal, 'turn', which, -360, 2);
  it.drive(petal, 'width', breath, 0.22);
  const paper = it.add('fill', { color: '#ff8f6b', opacity: 0.85 }, [petal], 'Paper');
  const tint = it.add(
    'formula',
    { code: 'r = 0\ng = 0.28 * cos(a3 * 6.2832)\nb = 0.35 * sin(a3 * 6.2832) + 0.2' },
    [which],
    'Tint',
  );
  it.drive(paper, 'color', tint, 1, 1, 1);
  it.drive(paper, 'color', tint, 1, 2, 2);
  it.repeat('30 petals', { count: 30, later: 0.27, blend: 'Multiply' }, which, breath, place, petal, paper, tint);
  const heart = it.add(
    'fill',
    { color: '#3d2b56' },
    [it.add('ellipse', { width: 0.09, height: 0.09 }, [], 'Middle')],
    'Plum',
  );
  const all = it.add('shapeLayers', {}, [paper, heart], 'Flower');
  const back = it.add('gradient', { from: '#fdf6ea', middle: '#fbf0df', to: '#f3e3cc' }, [], 'Table');
  it.add('screen', {}, [it.add('blend', { mode: 'Over' }, [back, all])]);
  write(
    'paper-flower',
    'One petal, 30 times. A Repeat gives each its own place and color, and starts it a little later.',
    it,
  );
}
{
  const it = new Build('Ink on your hands', { length: 60 });
  it.add('note', {
    text:
      'It asks for your camera. Nothing leaves this computer. Hold up one or two hands: open them for ' +
      'more ink, and move them to stir it.',
  });
  const camera = it.add('camera', { fit: 'Fill' });
  const hands = it.add('hands', {}, [camera]);
  const drop = (name: string, color: string, at: number) => {
    const one = it.add('flat', { size: 0, soft: 0.5, color }, [], name);
    const place = it.add(
      'formula',
      { code: `x = a${at + 1} * 1.78\ny = a${at + 2}\nsize = a${at + 5} * (0.03 + a${at + 3} * 0.22)` },
      [hands],
      `${name}’s place`,
    );
    it.drive(one, 'x', place, 1, 0);
    it.drive(one, 'y', place, 1, 1);
    it.drive(one, 'size', place, 1, 2);
    return one;
  };
  const both = it.add('blend', { mode: 'Screen' }, [
    drop('First hand', '#ff4d6d', 0),
    drop('Second hand', '#2fb8ff', 5),
  ]);
  const ink = it.add('fluid', { ink: 0.5, stays: 0.993, rise: 0.4, swirl: 0.5, calm: 0.3, stir: 1.6, reach: 0.12 }, [
    both,
    hands,
  ]);
  const dim = it.add('color', { brightness: 0.35, saturation: 0.3 }, [camera], 'You, darker');
  it.add('screen', {}, [it.add('blend', { mode: 'Screen' }, [dim, ink])]);
  write('hands', 'Ink that comes from your hands. It asks for your camera.', it);
}
{
  const it = new Build('Echoes of you', { length: 60 });
  it.add('note', {
    text:
      'It asks for your camera. Nothing leaves this computer. Dance, and what you did a moment ago ' +
      'dances behind you.',
  });
  const camera = it.add('camera', { fit: 'Fill' });
  const you = it.add('people', { soft: 0.2 }, [camera], 'You');
  const moves = it.add('movement', {}, [camera]);
  const past = it.add(
    'frames',
    { how: 'Echoes', mix: 'Lightest on top', back: 1.2, echoes: 6, fade: 0.8, seconds: 1.5 },
    [you],
    'You a moment ago',
  );
  const painted = it.add('recolor', {}, [past], 'In colors');
  it.drive(painted, 'offset', [moves, 1]);
  it.add('screen', {}, [it.add('blend', {}, [painted, you])]);
  write('echoes', 'You, cut out, with your last second in colors behind you. It asks for your camera.', it);
}
{
  const it = new Build('Gold', { length: 24 });
  const time = it.add('time', { tempo: 60 });
  const words = it.add('words', { text: 'Ygg', size: 0.62 }, [], 'Word');
  const solid = it.add('extrude', { size: 2, depth: 0.32, bevel: 0.022 }, [words]);
  const gold = it.add('material', { color: '#f0b24a', rough: 0.16, metal: 1 }, [solid], 'Gold');
  const word = it.add('moveMesh', { y: 0.02 }, [gold], 'Stands');
  const sway = it.add('wave', { speed: 0.125, low: -24, high: 24 }, [], 'Sway');
  it.drive(word, 'turnY', sway, 1);
  const floor = it.add(
    'material',
    { color: '#2a1b3d', rough: 0.42 },
    [
      it.add('moveMesh', { y: -0.58 }, [
        it.add('shapes', { shape: 'Sheet', width: 10, height: 10, depth: 10 }, [], 'Sheet'),
      ]),
    ],
    'Dark floor',
  );
  const lamp = it.add('light', { color: '#ff5f8f', strength: 1.2, reach: 5, y: 0.1, bulb: 0.05 }, [], 'Pink lamp');
  const second = it.add('light', { color: '#ffe2b8', strength: 1.2, reach: 5, y: 0.1, bulb: 0.05 }, [], 'Warm lamp');
  const way = it.add(
    'formula',
    { code: 'x = sin(a * 0.785) * 1.7\nz = cos(a * 0.785) * 1.3\nx2 = -x\nz2 = -z' },
    [time],
    'Around the word',
  );
  it.drive(lamp, 'x', way, 1, 0);
  it.drive(lamp, 'z', way, 1, 1);
  it.drive(second, 'x', way, 1, 2);
  it.drive(second, 'z', way, 1, 3);
  const all = it.add('joinMeshes', {}, [word, lamp, second], 'All of it');
  const film = it.add(
    'render',
    {
      around: 0,
      above: 9,
      distance: 3.1,
      lens: 40,
      shade: 0.15,
      shadows: 0.85,
      power: 0.8,
      light: 35,
      back: '#0b0714',
      mirrors: 0.9,
    },
    [all, floor],
  );
  it.add('screen', {}, [it.add('blur', { size: 0.05, glow: 0.35 }, [film], 'A little glow')]);
  write('gold', 'A word in gold, with two lamps that go around it.', it);
}
{
  const it = new Build('Lanterns', { length: 40 });
  const time = it.add('time', { tempo: 60 });
  const sky = it.add(
    'gradient',
    { shape: 'Straight', from: '#0a1030', middle: '#b8456a', to: '#120a1c', angle: 270 },
    [],
    'Evening',
  );
  const places = it.add(
    'scatter',
    { count: 8, shape: 'Disc', width: 3.6, size: 1, vary: 0, seed: 11, from: '#ffb35c', to: '#ff6a3d' },
    [],
    'Where they float',
  );
  const floating = it.add(
    'push',
    { wander: 0.35, swirl: 0.12, home: 0.5, scale: 0.6 },
    [it.add('movePoints', { y: 0.35 }, [places])],
    'Float',
  );
  const lanterns = it.add('light', { color: '#ffffff', strength: 0.5, reach: 3, bulb: 0.055 }, [floating], 'Lanterns');
  const stones = it.add(
    'copies',
    { size: 0.16, vary: 1 },
    [
      it.add('shapes', { shape: 'Ball', detail: 48 }, [], 'Ball'),
      it.add(
        'scatter',
        { count: 70, shape: 'Disc', width: 5, size: 1, vary: 0.8, seed: 4, from: '#ffffff', to: '#c8d0e8' },
        [],
        'Where they lie',
      ),
    ],
    'Stones',
  );
  const wet = it.add('material', { color: '#c9d2e6', rough: 0.12, metal: 0.9 }, [stones], 'Polished');
  const water = it.add(
    'material',
    { color: '#0d1a30', rough: 0.3, metal: 0.2 },
    [
      it.add(
        'deform',
        { how: 'Waves', amount: 0.05, scale: 3, speed: 0.4 },
        [it.add('shapes', { shape: 'Sheet', width: 10, height: 10, depth: 10, detail: 120 }, [], 'Sheet')],
        'Waves',
      ),
    ],
    'Dark water',
  );
  const all = it.add('joinMeshes', {}, [wet, lanterns, water], 'All of it');
  const film = it.add(
    'render',
    { above: 12, distance: 4.2, lens: 42, lookUp: 0.15, shade: 0.1, power: 0.15, mirrors: 0.7, behind: true },
    [all, null, null, sky],
  );
  it.drive(film, 'around', time, 4);
  it.add('screen', {}, [it.add('blur', { size: 0.04, glow: 0.3 }, [film], 'A little glow')]);
  write('lanterns', 'Eight lamps over dark water, under an evening sky that the stones mirror.', it);
}
{
  // Four looks for one song, each in a group of its own.
  const it = new Build('Set list', { length: 64 });
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [
    it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass'),
  ]);
  const pulse = it.add('envelope', { rise: 0.01, fall: 0.5 }, [beat], 'Pulse');
  const time = it.add('time');

  const spin = it.add('flat', { shape: 'Star', sides: 5, size: 0.62, color: '#ff5b45' }, [], 'Star');
  it.drive(spin, 'turn', time, 40);
  it.drive(spin, 'size', pulse, 0.14);
  const night = it.add(
    'gradient',
    { shape: 'Straight', from: '#2a1446', middle: '#1a0f2e', to: '#120a22' },
    [],
    'Night',
  );
  const on = it.add('blend', {}, [night, spin], 'On it');
  const twist = it.add('frames', { how: 'Slit scan', back: 1.6, seconds: 2, rate: '60' }, [on], 'Twist');
  it.group('Twist', spin, night, on, twist);

  const which = it.add('whichCopy');
  const ring = it.add('ellipse', { width: 0.1, height: 0.1 }, [], 'Ring');
  const wide = it.add('formula', { code: 'a * 1.7 + b * 0.2 * a' }, [which, pulse], 'How wide');
  it.drive(ring, 'width', wide, 1);
  it.drive(ring, 'height', wide, 1);
  const line = it.add('outline', { width: 0.018, color: '#ffd166' }, [ring], 'Line');
  it.repeat('Rings', { count: 9 }, which, wide, ring, line);
  const blue = it.add('gradient', { shape: 'Straight', from: '#0c3b4a', middle: '#0b2f45', to: '#0a1f38' }, [], 'Sea');
  const rings = it.add('warp', { how: 'Waves', amount: 0.05, scale: 3 }, [it.add('blend', {}, [blue, line])], 'Ripple');
  it.drive(rings, 'amount', pulse, 0.06);

  const ball = it.add('flat', { size: 0.2, color: '#7be0c3' }, [], 'Ball');
  const orbit = it.add('formula', { code: 'x = sin(t * 2.1) * 0.62\ny = cos(t * 2.9) * 0.6' }, [], 'Way');
  it.drive(ball, 'x', orbit, 1);
  it.drive(ball, 'y', orbit, 1, 1);
  const trail = it.add('frames', { how: 'Echoes', back: 1.4, echoes: 14, fade: 0.86, seconds: 1.5 }, [ball], 'Echoes');
  const dusk = it.add('gradient', { shape: 'Straight', from: '#123c3a', middle: '#0f2b33', to: '#0b1a26' }, [], 'Dusk');
  const bouncing = it.add('blend', {}, [dusk, trail], 'Over it');
  it.group('Echoes', ball, orbit, trail, dusk, bouncing);

  const cells = it.add('cells', {}, [], 'Glass');
  const turned = it.add('warp', { how: 'Mirrors', amount: 0.4, scale: 6 }, [cells], 'Mirrors');
  it.group('Glass', cells, turned);

  const every = it.add('someEvents', { every: 8 }, [beat], 'Every 8th beat');
  const set = it.add(
    'scenes',
    { how: 'Dissolve', seconds: 0.9 },
    [twist, rings, bouncing, turned, null, null, null, null, every],
    'Set list',
  );
  it.add('screen', {}, [set]);
  it.add('speaker', {}, [music]);
  write('set-list', 'Four looks and one song. Every 8th beat goes to the next, and so do the keys 1 to 4.', it);
}
{
  const it = new Build('Tab music', { length: 60 });
  it.add('note', { text: 'Play music in another tab. Then select Tab sound, and press Choose a tab.' });
  const sound = it.add('tabSound');
  const bands = it.add(
    'spectrum',
    { bands: 3, low: 40, high: 9000, gain: 1.5, fall: 0.12 },
    [sound],
    'Low, middle, high',
  );
  const even = it.add('overTime', { how: 'From lowest to highest', seconds: 6 }, [bands], 'Loud or soft music');
  const smooth = it.add('smooth', { rise: 0.02, fall: 0.22 }, [even]);
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [sound], 'Bass');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [low]);
  const pulse = it.add('envelope', { rise: 0.01, fall: 0.4 }, [beat], 'Pulse');
  const time = it.add('time');
  const ring = (name: string, shape: string, color: string, size: number, channel: number, turn: number) => {
    const id = it.add('flat', { shape, sides: 6, size, line: 0.012, soft: 0.05, color }, [], name);
    it.drive(id, 'size', smooth, 0.4, channel);
    it.drive(id, 'line', smooth, 0.012, channel);
    it.drive(id, 'turn', time, turn);
    return id;
  };
  const inner = it.add('blend', { mode: 'Add' }, [
    ring('Low', 'Polygon', '#ff3d71', 0.5, 0, 9),
    ring('Middle', 'Circle', '#ffb03a', 0.3, 1, 0),
  ]);
  const rings = it.add('blend', { mode: 'Add' }, [inner, ring('High', 'Star', '#35c8ff', 0.12, 2, -24)], 'Rings');
  const before = it.add('feedback', { keep: 0.86, zoom: 1.03, turn: 0.6 });
  it.drive(before, 'zoom', pulse, 0.03);
  const both = it.add('blend', { mode: 'Lighter' }, [before, rings]);
  it.wire(both, before, 0);
  const night = it.add('gradient', { shape: 'Round', from: '#1a1440', middle: '#0c0a22', to: '#05050f' }, [], 'Night');
  const glow = it.add('blur', { size: 0.025, glow: 0.3 }, [it.add('blend', { mode: 'Add' }, [night, both])], 'Glow');
  it.drive(glow, 'glow', pulse, 0.35);
  it.add('screen', {}, [glow]);
  write('tab-music', 'Rings that move to whatever another tab plays. You choose the tab.', it);
}
{
  const it = new Build('Ink', { length: 60 });
  it.add('note', { text: 'Move the mouse over the output to stir it.' });
  const time = it.add('time');
  const drops = it.add(
    'formula',
    { code: 'x = sin(t * 0.7) * 0.9\ny = sin(t * 1.1) * 0.45\nx2 = sin(t * 0.5 + 2) * 1.1\ny2 = cos(t * 0.9) * 0.4' },
    [time],
    'Where the ink falls',
  );
  const one = it.add('flat', { shape: 'Circle', size: 0.07, soft: 0.4, color: '#ff4d6d' }, [], 'Red ink');
  it.drive(one, 'x', drops, 1, 0);
  it.drive(one, 'y', drops, 1, 1);
  const two = it.add('flat', { shape: 'Circle', size: 0.07, soft: 0.4, color: '#2fb8ff' }, [], 'Blue ink');
  it.drive(two, 'x', drops, 1, 2);
  it.drive(two, 'y', drops, 1, 3);
  const both = it.add('blend', { mode: 'Screen' }, [one, two]);
  const fluid = it.add('fluid', { ink: 0.6, stays: 0.997, rise: 0.9, swirl: 0.55, calm: 0.25, reach: 0.1 }, [
    both,
    it.add('mouse'),
  ]);
  const light = it.add('color', { contrast: 1.15, saturation: 1.25, brightness: 1.25 }, [fluid]);
  it.add('screen', {}, [light]);
  write('ink', 'Two inks in water. Stir them with your mouse.', it);
}
{
  const it = new Build('Fireworks', { length: 60 });
  const time = it.add('time', { tempo: 70 });
  const press = it.add('button', {}, [], 'One more');
  const when = it.add('either', {}, [
    [time, 1],
    [press, 1],
  ]);
  const count = it.add('count', {}, [when], 'Which one');
  // The place of each comes from its number, so that a recording is always the same.
  const place = it.add(
    'formula',
    { code: 'x = sin(a1 * 12.9) * 1.7\ny = 0.9 + sin(a1 * 7.3) * 0.5' },
    [count],
    'Where',
  );
  const seed = it.add('scatter', { count: 1, width: 0 }, [], 'One point');
  const start = it.add('movePoints', {}, [seed], 'Put it there');
  it.drive(start, 'x', place, 1, 0);
  it.drive(start, 'y', place, 1, 1);
  const sparks = it.add(
    'emit',
    {
      rate: 0,
      burst: 900,
      life: 2.6,
      speed: 2.1,
      spread: 1,
      gravity: 0.7,
      wander: 0.15,
      drag: 1.1,
      width: 0.05,
      size: 0.8,
      young: '#fff3c4',
      old: '#ff2e7e',
    },
    [start, when],
    'Sparks',
  );
  const fountain = it.add(
    'emit',
    {
      rate: 700,
      life: 1.8,
      speed: 3,
      spread: 0.2,
      gravity: 2.4,
      wander: 0.3,
      drag: 0.4,
      size: 0.5,
      young: '#c9f2ff',
      old: '#3d5bff',
    },
    [],
    'Fountain',
  );
  const low = it.add('movePoints', { y: -1.3 }, [fountain], 'On the ground');
  const all = it.add('joinPoints', {}, [sparks, low]);
  const film = it.add('render', { around: 0, above: 2, distance: 4.6, points: 1.3, back: '#04040d' }, [
    null,
    null,
    all,
  ]);
  const before = it.add('feedback', { keep: 0.88, zoom: 1 });
  const both = it.add('blend', { mode: 'Lighter' }, [before, film], 'With trails');
  it.wire(both, before, 0);
  it.add('screen', {}, [it.add('blur', { size: 0.02, glow: 0.8 }, [both], 'Glow')]);
  write('fireworks', 'Sparks that are born on the beat, or when you press the button.', it);
}
{
  const it = new Build('Planet', { length: 60 });
  const ground = it.add('noise', { scale: 3.2, speed: 0.02, detail: 6, contrast: 1.5 }, [], 'Heights');
  const land = it.add(
    'recolor',
    { one: '#0a1f5c', two: '#1c6fb8', three: '#3f9b57', four: '#f4efe0' },
    [ground],
    'Sea, land and snow',
  );
  const ball = it.add('shapes', { shape: 'Ball', width: 2, height: 2, depth: 2, detail: 64 });
  const planet = it.add('wrap', {}, [ball, land], 'The map on the ball');
  const time = it.add('time');
  const turned = it.add('moveMesh', { turnZ: 18 }, [planet], 'Turn it');
  it.drive(turned, 'turnY', time, 9);
  const ring = it.add(
    'shapes',
    { shape: 'Ring', width: 3.5, height: 0.02, depth: 3.5, thick: 0.18, detail: 96 },
    [],
    'Ring',
  );
  const stripes = it.add('pattern', {
    shape: 'Stripes',
    size: 0.08,
    share: 0.5,
    speed: 0.1,
    back: '#3a2f55',
    front: '#e9c9a0',
  });
  const rings = it.add(
    'moveMesh',
    { turnZ: 18, turnX: 8 },
    [it.add('wrap', {}, [ring, stripes], 'Stripes on the ring')],
    'Tilt it',
  );
  const stars = it.add(
    'scatter',
    { count: 1500, shape: 'Sphere', width: 30, size: 4, vary: 0.8, from: '#ffffff', to: '#9db8ff' },
    [],
    'Stars',
  );
  const film = it.add(
    'render',
    { distance: 4.6, above: 16, light: 50, shade: 0.06, shine: 0.25, points: 1, back: '#02030a' },
    [turned, rings, stars],
  );
  it.keys(film, 'around', [
    [0, -20],
    [30, 25],
    [60, -20],
  ]);
  it.add('screen', {}, [it.add('blur', { size: 0.02, glow: 0.3 }, [film], 'Glow')]);
  write('planet', 'A map made of noise, wrapped on a ball.', it);
}
// Three small ones, without music.
{
  const it = new Build('Meadow', { length: 60 });
  const hills = it.add(
    'deform',
    { how: 'Waves', amount: 0.62, scale: 0.5, speed: 0 },
    [it.add('shapes', { shape: 'Sheet', width: 8.4, depth: 8.4, detail: 60 }, [], 'Sheet')],
    'Hills',
  );
  const places = it.add(
    'scatter',
    { count: 8500, vary: 0.4, from: '#4c9a22', to: '#b4cc34' },
    [hills],
    'Where grass grows',
  );
  const wind = it.add(
    'formulaPoints',
    {
      code:
        'gust = noise(x * 0.7 - t * 0.9 + z * 0.3)\n' +
        'size = size * (0.95 + gust * 0.45)\n' +
        'r = r + gust * gust * 0.95\n' +
        'g = g + gust * gust * 0.6',
    },
    [places],
    'Wind',
  );
  const blades = it.add(
    'path',
    {
      path:
        'M12 50 L9.8 33.7 L5.5 20.7 L0 12 L6.8 20.3 L11.7 33.4 L14 50 Z M15 50 L13.8 30 L11.9 14.2 L9 3 ' +
        'L13.4 14.6 L16.1 30.9 L17 50 Z M18 50 L18.9 28 L21.6 11.1 L26 0 L23 12.8 L21 29.6 L20 50 Z M21 ' +
        '50 L23.6 35.2 L29 23 L36 15 L30.4 24.5 L25.8 36.4 L23 50 Z M8 50 L5 40.3 L0.2 33.1 L-6 28 L1.7 ' +
        '32.6 L7.3 40.1 L10 50 Z M25 50 L27.6 41.9 L32.6 35.7 L39 32 L33.5 36.8 L29.2 42.8 L27 50 Z',
      size: 1,
    },
    [],
    'Blades',
  );
  const tuft = it.add('extrude', { size: 1, depth: 0.012, bevel: 0, keep: false }, [blades], 'Tuft');
  const grass = it.add('copies', { size: 0.62, vary: 1 }, [tuft, places], 'Grass');
  it.wire(wind, grass, 1);
  const ground = it.add('material', { color: '#0f2407', rough: 1 }, [hills], 'Ground');
  const film = it.add(
    'render',
    {
      above: 19,
      distance: 3.7,
      lens: 44,
      light: 35,
      shade: 0.5,
      shine: 0.05,
      shadows: 0.5,
      back: '#f7f3cf',
      fog: 0.2,
      fogFrom: 2.8,
      lookUp: 0.12,
    },
    [grass, ground],
  );
  it.keys(film, 'around', [
    [0, -14],
    [30, 14],
    [60, -14],
  ]);
  it.add('screen', {}, [film]);
  write('meadow', 'Grass on soft hills, and wind that goes over it.', it);
}
{
  const it = new Build('Seedhead', { length: 60 });
  const spiral = it.add(
    'formulaPoints',
    {
      count: 1400,
      code:
        'turn = n * (2.39996 + sin(t * 0.1047) * 0.0016)\n' +
        'far = sqrt(i)\n' +
        'x = cos(turn) * far * 1.6\n' +
        'z = sin(turn) * far * 1.6\n' +
        'y = 0.7 * (1 - i) + sin(far * 9 - t * 1.2) * 0.05\n' +
        'size = 0.8 + far * 0.35\n' +
        'r = mix(0.10, 1.0, smoothstep(0.15, 0.6, far))\n' +
        'g = mix(0.16, 0.6 + far * 0.2 + pow(far, 6) * 0.17, smoothstep(0.15, 0.6, far))\n' +
        'b = mix(0.03, 0.02 + pow(far, 6) * 0.55, smoothstep(0.15, 0.6, far))',
    },
    [],
    'Spiral',
  );
  const seed = it.add('shapes', { shape: 'Ball', width: 1, height: 1.6, depth: 1, detail: 14 }, [], 'Seed');
  const seeds = it.add(
    'material',
    { own: false, rough: 0.25 },
    [it.add('copies', { size: 0.092 }, [seed, spiral], 'A seed at each')],
    'Shiny',
  );
  const film = it.add(
    'render',
    {
      above: 56,
      distance: 4.5,
      lens: 45,
      lookUp: -0.06,
      light: 40,
      shade: 0.12,
      shadows: 0.9,
      power: 0.6,
      back: '#0a0b07',
    },
    [seeds],
  );
  it.drive(film, 'around', it.add('time'), 3);
  it.add('screen', {}, [film]);
  write('seedhead', 'The spiral of a sunflower, which one small number in its formula lays out anew.', it);
}
{
  const it = new Build('Sand garden', { length: 60 });
  const lines = it.add(
    'pattern',
    { shape: 'Stripes', size: 0.035, soft: 1, turn: 90, speed: 0, back: '#000000', front: '#ffffff' },
    [],
    'Raked lines',
  );
  const rings = it.add(
    'pattern',
    { shape: 'Rings', size: 0.035, soft: 1, speed: 0.1, back: '#000000', front: '#ffffff' },
    [],
    'Raked rings',
  );
  const round = it.add(
    'crop',
    { left: 0.25, right: 0.25, top: 0.06, bottom: 0.06, round: 1, soft: 0.02 },
    [rings],
    'Only around the stones',
  );
  const raked = it.add('blend', {}, [lines, round]);
  const sand = it.add(
    'relief',
    { amount: 0.045 },
    [it.add('shapes', { shape: 'Sheet', width: 10, depth: 5.62, detail: 160 }, [], 'Sheet'), raked],
    'Sand',
  );
  const white = it.add('material', { color: '#efece4', rough: 0.95 }, [sand], 'White');
  const ball = it.add(
    'deform',
    { how: 'Noise', amount: 0.7, scale: 1.6, speed: 0 },
    [it.add('shapes', { shape: 'Ball', width: 1, height: 0.7, depth: 0.8, detail: 80 }, [], 'Ball')],
    'Stone',
  );
  const spots = it.add(
    'formulaPoints',
    { count: 3, code: 'x = n * 0.62 - 0.55\nz = sin(n * 2.2) * 0.5 - 0.1\ny = 0.1\nsize = 1.1 - n * 0.33\nr = 1' },
    [],
    'Three places',
  );
  const stones = it.add(
    'material',
    { color: '#101110', rough: 0.35 },
    [it.add('copies', { size: 0.75, vary: 1 }, [ball, spots], 'Three stones')],
    'Black',
  );
  const film = it.add(
    'render',
    {
      around: 14,
      above: 46,
      distance: 3.7,
      lens: 34,
      shade: 0.05,
      power: 0.85,
      shadows: 0.95,
      mirrors: 0.5,
      back: '#efece4',
    },
    [white, stones],
  );
  it.keys(film, 'light', [
    [0, 60],
    [30, 130],
    [60, 60],
  ]);
  it.add('screen', {}, [film]);
  write('sand-garden', 'White sand, raked around three black stones, while the light goes around.', it);
}
list.push({
  file: 'opal.yggf',
  name: 'Opal',
  about: 'Thick paint that folds over itself. Stir it with your mouse.',
  ...(existsSync('public/examples/opal.webp') && { picture: 'opal.webp' }),
});
list.push({
  file: 'veil.yggf',
  name: 'Veil',
  about: 'Thin sheets of light that fold in the dark. Draw your mouse through them.',
  ...(existsSync('public/examples/veil.webp') && { picture: 'veil.webp' }),
});
list.push({
  file: 'tremor.yggf',
  name: 'Tremor',
  about: 'Dark sand on a pale plate that the music shakes. Your mouse is a finger that holds it still.',
  ...(existsSync('public/examples/tremor.webp') && { picture: 'tremor.webp' }),
});
list.push({
  file: 'whorl.yggf',
  name: 'Whorl',
  about: 'An endless fall through a carved space that turns inside out. Your mouse takes hold of one end.',
  ...(existsSync('public/examples/whorl.webp') && { picture: 'whorl.webp' }),
});
list.push({
  file: 'moss.yggf',
  name: 'Moss',
  about: 'Coiled ferns unroll where you stand, and sway when you move.',
  ...(existsSync('public/examples/moss.webp') && { picture: 'moss.webp' }),
});
list.push({
  file: 'loom.yggf',
  name: 'Loom',
  about: 'A cloth that weaves the song while you listen.',
  ...(existsSync('public/examples/loom.webp') && { picture: 'loom.webp' }),
});
list.push({
  file: 'poster.yggf',
  name: 'Poster',
  about: 'The word LOOP in two inks, laid out anew by each chord.',
  ...(existsSync('public/examples/poster.webp') && { picture: 'poster.webp' }),
});
list.push({
  file: 'paper.yggf',
  name: 'Paper',
  about: 'Cut paper that jumps and turns over to the music.',
  ...(existsSync('public/examples/paper.webp') && { picture: 'paper.webp' }),
});
list.push({
  file: 'slow-glass.yggf',
  name: 'Slow glass',
  about: 'You in sheets of colored glass, each from another moment.',
  ...(existsSync('public/examples/slow-glass.webp') && { picture: 'slow-glass.webp' }),
});
list.push({
  file: 'slipstream.yggf',
  name: 'Slipstream',
  about: 'Follow a bird down a canyon, while the music changes the colors.',
  ...(existsSync('public/examples/slipstream.webp') && { picture: 'slipstream.webp' }),
});
// `npm run drops -- public/examples black-hole kaleido tube` makes these out of presets of ygg-drop.
list.push({
  file: 'undertow.yggf',
  name: 'Undertow',
  about: 'The sound as a ring, in a current that it moves itself.',
  ...(existsSync('public/examples/undertow.webp') && { picture: 'undertow.webp' }),
});
list.push({
  file: 'ember.yggf',
  name: 'Ember',
  about: 'Cooling rock with a material of its own. Its cracks shine on an HDR screen.',
  ...(existsSync('public/examples/ember.webp') && { picture: 'ember.webp' }),
});
list.push({
  file: 'black-hole.yggf',
  name: 'Black hole',
  about: 'Light that bends around it. Each ring of its disc is one pitch of the music.',
  ...(existsSync('public/examples/black-hole.webp') && { picture: 'black-hole.webp' }),
});
list.push({
  file: 'kaleido.yggf',
  name: 'Kaleido',
  about: 'A loop of paint, seen in a kaleidoscope.',
  ...(existsSync('public/examples/kaleido.webp') && { picture: 'kaleido.webp' }),
});
list.push({
  file: 'tube.yggf',
  name: 'Tube',
  about: 'A ring of sound that sinks into a tunnel.',
  ...(existsSync('public/examples/tube.webp') && { picture: 'tube.webp' }),
});
writeFileSync('public/examples/list.json', `${JSON.stringify(list, null, 1)}\n`);
console.log(`${list.length} examples`);
