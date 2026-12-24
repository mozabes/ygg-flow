/** Writes the example projects. Each one is built with the editor's own edits, so it can't have a wire that doesn't fit. */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { KINDS, rgb } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Ease, type Flow, type SettingValue } from '../src/flow/types.ts';

type Ref = number | [number, number];
const from = (it: Ref) => (typeof it === 'number' ? { node: it, output: 0 } : { node: it[0], output: it[1] });

class Build {
  flow: Flow;
  constructor(name: string, length: number) { this.flow = { ...emptyFlow(name), length }; }
  /** A color can be written as `#rrggbb`, and a choice as its words. */
  add(kind: string, settings: Record<string, SettingValue | boolean> = {}, inputs: (Ref | null)[] = [], name?: string): number {
    const known = KINDS.get(kind);
    if (!known) throw new Error(`There is no ${kind}.`);
    const [flow, id] = edits.add(this.flow, kind, 0, 0);
    this.flow = name ? edits.change(flow, id, { name }) : flow;
    for (const [key, value] of Object.entries(settings)) {
      const it = known.settings.find((s) => s.key === key);
      if (!it) throw new Error(`${kind} has no setting ${key}.`);
      const to = it.kind === 'color' ? rgb(value as string) : it.kind === 'choice' && typeof value === 'string' ? it.options.indexOf(value) : typeof value === 'boolean' ? Number(value) : value;
      if (it.kind === 'choice' && to === -1) throw new Error(`${kind}.${key} has no ${value}.`);
      this.flow = edits.set(this.flow, id, key, to);
    }
    inputs.forEach((it, i) => { if (it !== null) this.wire(it, id, i); });
    return id;
  }
  wire(it: Ref, to: number, input: number) {
    const wire = from(it);
    if (!canConnect(edits.byId(this.flow), wire, to, input)) throw new Error(`Node ${wire.node} doesn't fit into input ${input} of ${to}.`);
    this.flow = edits.connect(this.flow, wire, to, input);
  }
  drive(to: number, key: string, it: Ref, amount: number, channel = 0) {
    this.flow = edits.drive(this.flow, to, { key, part: 0, from: from(it), channel, amount });
  }
  keys(to: number, key: string, list: [number, number][], ease: Ease = 'smooth') {
    this.flow = edits.setKeys(this.flow, to, key, list.map(([time, value]) => ({ time, value, ease })));
  }
  group(name: string, ...ids: number[]) {
    const [flow, id] = edits.group(this.flow, new Set(ids), name);
    this.flow = edits.tidy(flow, id, height(flow));
    return id;
  }
}
const height = (flow: Flow) => {
  const nodes = edits.byId(flow);
  return (node: Flow['nodes'][number]) => {
    const { inputs, outputs } = portsOf(nodes, node);
    return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
  };
};
const list: { file: string; name: string; about: string }[] = [];
function write(file: string, about: string, it: Build) {
  const flow = edits.tidy(it.flow, undefined, height(it.flow));
  writeFileSync(`public/examples/${file}.yggf`, `${JSON.stringify(flow, null, 1)}\n`);
  list.push({ file: `${file}.yggf`, name: flow.name, about });
}
const MUSIC = './examples/night-loop.ogg';
mkdirSync('public/examples', { recursive: true });

{
  const it = new Build('Night city', 32);
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const bands = it.add('spectrum', { bands: 48, low: 45, high: 9000, gain: 1.5, fall: 0.25 }, [music]);
  const smooth = it.add('smooth', { rise: 0.03, fall: 0.25 }, [bands]);
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [low]);
  const pulse = it.add('envelope', { rise: 0.01, fall: 0.4 }, [beat], 'Pulse');
  const grid = it.add('grid', { columns: 48, rows: 56, width: 7, depth: 9, raise: 1.9, past: 1, low: '#2438a8', high: '#ff6f91' }, [smooth]);
  const box = it.add('shapes', { shape: 'Box', detail: 3 });
  const towers = it.add('copies', { size: 0.105, stand: true }, [box, grid], 'Towers');
  const film = it.add('render', { around: 24, above: 24, distance: 6.4, lens: 50, lookUp: 0.35, light: 60, shade: 0.35, shine: 0.6, color: '#ffffff', back: '#070a1a' }, [towers]);
  it.keys(film, 'around', [[0, -28], [16, 34], [32, -28]]);
  it.keys(film, 'above', [[0, 15], [8, 32], [16, 20], [24, 48], [32, 15]]);
  it.drive(film, 'distance', pulse, -0.35);
  const glow = it.add('blur', { size: 0.035, glow: 0.7 }, [film], 'Glow');
  it.drive(glow, 'glow', pulse, 0.9);
  it.add('screen', {}, [glow]);
  it.add('speaker', { volume: 0.7 }, [music]);
  it.add('record', {}, [glow, music]);
  write('night-city', 'Music as a skyline that moves away from you.', it);
}
{
  const it = new Build('Swarm', 32);
  const music = it.add('audio', { file: MUSIC }, [], 'Music');
  const low = it.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.05 }, [music], 'Bass');
  const beat = it.add('beat', { jump: 1.25, gap: 0.3 }, [low]);
  const pulse = it.add('envelope', { fall: 0.35 }, [beat], 'Pulse');
  const mouse = it.add('mouse');
  const follow = it.add('smooth', { rise: 0.25, fall: 0.25 }, [mouse], 'Follow');
  const start = it.add('scatter', { count: 60000, shape: 'Sphere', width: 2.2, size: 0.55, vary: 0.8, from: '#38d6ff', to: '#ff5fa2' });
  const push = it.add('push', { swirl: 0.5, wander: 1.4, scale: 1.4, home: 5, drag: 2.4, burst: 1.7 }, [start, beat]);
  it.drive(push, 'wander', pulse, 5);
  const film = it.add('render', { around: 0, above: 12, distance: 4.4, points: 1, back: '#04050c' }, [null, null, push]);
  it.keys(film, 'around', [[0, 0], [32, 360]], 'straight');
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
  const it = new Build('Kaleidoscope', 30);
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
  const it = new Build('Earthquakes today', 40);
  const rows = it.add('table', { from: 'Web address', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.csv', refresh: 300 }, [], 'USGS, last day');
  const some = it.add('filter', { column: 'mag', test: 'Is more than', value: '1' }, [rows], 'Above 1');
  const largest = it.add('sort', { column: 'mag', limit: 5 }, [some], 'The largest five');
  const map = { x: 'longitude', z: 'latitude', width: 5.4, depth: 2.7, range: 'My own range', xFrom: -180, xTo: 180, zFrom: 90, zTo: -90 };
  const points = it.add('pointsFromTable', { ...map, y: 'mag', yFrom: 0, yTo: 7, sizeBy: 'mag', colorBy: 'depth', height: 1.3, size: 5, low: '#ffd166', high: '#ff3d6e' }, [some]);
  const box = it.add('shapes', { shape: 'Cylinder', width: 0.5, depth: 0.5, detail: 12 });
  const bars = it.add('copies', { size: 0.011, stand: true }, [box, points], 'Bars');
  const land = it.add('table', { from: 'File', file: './examples/land.csv' }, [], 'Land');
  const places = it.add('pointsFromTable', { ...map, y: 'none', height: 0, size: 1, low: '#3a4a80', high: '#3a4a80' }, [land], 'Places');
  const tile = it.add('shapes', { shape: 'Cylinder', height: 0.2, detail: 6 }, [], 'Tile');
  const ground = it.add('copies', { size: 0.022 }, [tile, places], 'Map');
  const turn = it.add('wave', { speed: 0.025, low: -32, high: 32 }, [], 'Turn');
  const film = it.add('render', { around: 0, above: 38, distance: 4.3, lookUp: 0.1, shade: 0.5, color: '#ffffff', back: '#0a0f1f' }, [bars, ground, points]);
  it.drive(film, 'around', turn, 1);
  const top = it.add('sample', { column: 'mag', row: 1 }, [largest], 'Strongest');
  const words = it.add('text', { text: 'Strongest in the last day: {1}', size: 0.05, y: -0.82, decimals: 1, color: '#e8ecff' }, [top]);
  const both = it.add('blend', {}, [film, words]);
  it.add('screen', {}, [both]);
  write('earthquakes', 'Live data from the USGS: how strong, how deep and where.', it);
}
{
  copyFileSync('../ygg-animation/samples/showcase/orbits.yggab', 'public/examples/orbits.yggab');
  const it = new Build('Animation in a loop', 24);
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
  const it = new Build('Stars on springs', 30);
  const time = it.add('time', { tempo: 90 });
  const places = it.add('noise', { speed: 2.4, scale: 1, contrast: 2.2, low: -1.1, high: 1.1, channels: 4 }, [], 'Places');
  const jump = it.add('hold', {}, [[places, 1], [time, 1]], 'A new place each beat');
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
writeFileSync('public/examples/list.json', `${JSON.stringify(list, null, 1)}\n`);
console.log(`${list.length} examples`);
