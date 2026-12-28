/** The small project that the page builds in front of the reader, and one node for each kind of wire. */
import { KINDS, rgb, type Wire } from '../../nodes/catalog.ts';
import * as edits from '../flow/edits.ts';
import { emptyFlow, type Ease, type Flow, type SettingValue } from '../flow/types.ts';

/** Nodes in here run, but the graph on the page doesn't show them. */
const HIDDEN = 1e6;
const LENGTH = 32;
/** The stills of graphs have this many pixels for each of the graph's own. */
export const SHARP = 1.5;

let flow: Flow = { ...emptyFlow('A small one'), length: LENGTH };
/** A color can be written as `#rrggbb`, and a choice as its words. */
function add(
  kind: string,
  name: string,
  at: [number, number] | null,
  settings: Record<string, SettingValue> = {},
  inputs: (number | null)[] = [],
) {
  const [next, id] = edits.add(flow, kind, ...(at ?? [0, 0]), at ? undefined : HIDDEN);
  flow = edits.change(next, id, { name });
  for (const [key, value] of Object.entries(settings)) {
    const it = KINDS.get(kind)!.settings.find((s) => s.key === key)!;
    flow = edits.set(
      flow,
      id,
      key,
      it.kind === 'color' ? rgb(value as string) : it.kind === 'choice' ? it.options.indexOf(value as string) : value,
    );
  }
  inputs.forEach((node, i) => {
    if (node !== null) wire(node, id, i);
  });
  return id;
}
const wire = (node: number, to: number, input = 0) => {
  flow = edits.connect(flow, { node, output: 0 }, to, input);
};
const drive = (node: number, to: number, key: string, amount: number) => {
  flow = edits.drive(flow, to, { key, part: 0, from: { node, output: 0 }, channel: 0, amount });
};
const keys = (to: number, key: string, list: [number, number][], ease: Ease = 'smooth') => {
  flow = edits.setKeys(
    flow,
    to,
    key,
    list.map(([time, value]) => ({ time, value, ease })),
  );
};

const star = add('flat', 'Star', [0, 0], { shape: 'Star', size: 0.5, sides: 5, line: 0.03, color: '#ffffff' });
const colors = add('gradient', 'Colors', [0, 250], {
  shape: 'Around',
  from: '#ff3d81',
  middle: '#ff7a3d',
  to: '#6a3dff',
  repeat: 2,
});
const painted = add('blend', 'Star in colors', [290, 90], { mode: 'Multiply' }, [colors, star]);
const music = add('audio', 'Music', [-580, -30], { file: './examples/night-loop.ogg' });
const bass = add('spectrum', 'Bass', [-290, -30], { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.12 }, [music]);
const before = add('feedback', 'The picture before', [290, 390], { keep: 0.95, zoom: 1.075, turn: 2.5 });
const both = add('blend', 'Both together', [580, 200], { mode: 'Lighter' }, [before, painted]);
wire(both, before);
const mirrors = add('warp', 'Mirrors', [870, 200], { how: 'Mirrors', amount: 0.1, scale: 7, speed: 0.08 }, [both]);
const glow = add('blur', 'Glow', [1160, 200], { size: 0.02, glow: 0.2 }, [mirrors]);
const screen = add('screen', 'Screen', null);
const speaker = add('speaker', 'Speaker', null, { volume: 0 }, [music]);

// One node for each kind of wire. They only run while they can be seen.
const bands = add('spectrum', 'Music', null, { bands: 24, low: 45, high: 9000, gain: 1.5, fall: 0.2 }, [music]);
const beat = add('beat', 'Beat', null, { jump: 1.25, gap: 0.3 }, [bass]);
const cells = add('cells', 'Cells', null, { scale: 5, low: '#1b2a6b', high: '#ff7a90', line: '#05070d' });
const petal = add('ellipse', 'Petal', null, { width: 0.16, height: 0.42 });
const pink = add('fill', 'Pink', null, { color: '#ff6f91', opacity: 0.75 }, [petal]);
const flower = add('shapeCopies', 'Flower', null, { how: 'Around a circle', count: 9, radius: 0.22 }, [pink]);
const butterfly = add('attractor', 'Butterfly', null, { count: 9000 });
const ring = add('shapes', 'Ring', null, {
  shape: 'Ring',
  width: 1.8,
  height: 1.8,
  depth: 1.8,
  thick: 0.35,
  detail: 40,
});
const bent = add('deform', 'Bent ring', null, { how: 'Noise', amount: 0.35 }, [ring]);
const rows = add('table', 'Table', null);
const always = new Set([
  music,
  bass,
  screen,
  speaker,
  bands,
  beat,
  cells,
  petal,
  pink,
  flower,
  butterfly,
  ring,
  bent,
  rows,
]);

export const WIRES: { type: Wire; name: string; about: string; node: number }[] = [
  { type: 'signal', name: 'Signal', about: 'Numbers that keep changing: music, a slider, your mouse.', node: bands },
  {
    type: 'event',
    name: 'Event',
    about: 'Something that happens at a moment, like a drum or a key press.',
    node: beat,
  },
  {
    type: 'image',
    name: 'Image',
    about: 'A picture, a video, your camera, or something painted on the spot.',
    node: cells,
  },
  {
    type: 'shape',
    name: 'Shape',
    about: 'A drawing or words, sharp at any size, that you can still change.',
    node: flower,
  },
  { type: 'points', name: 'Points', about: 'Thousands of dots that fly, flock, swirl, and burst.', node: butterfly },
  { type: 'mesh', name: 'Mesh', about: 'Things in 3D, with light, shadow, and what they are made of.', node: bent },
  {
    type: 'table',
    name: 'Table',
    about: 'Rows from a file or a web address, such as today’s earthquakes.',
    node: rows,
  },
];

export interface Step {
  title: string;
  text: string;
  flow: Flow;
}
/** The project with only these nodes in its graph, and the last of them on the screen. */
function only(shown: number[], isDriven: boolean): Flow {
  const kept = new Set([...always, ...shown]);
  const seen = new Set(shown);
  const last = shown.at(-1)!;
  const nodes = flow.nodes
    .filter((it) => kept.has(it.id))
    .map((it) => ({
      ...it,
      within: seen.has(it.id) ? undefined : HIDDEN,
      drives: isDriven ? it.drives : [],
      inputs: it.id === screen ? { 0: { node: last, output: 0 } } : it.inputs,
    }));
  return { ...flow, nodes };
}
const first = [star];
const second = [star, colors, painted];
const third = [music, bass, ...second];
const fourth = [...third, before, both];
const fifth = [...fourth, mirrors, glow];
drive(bass, star, 'size', 0.4);
const plain = [only(first, false), only(second, false), only(third, true), only(fourth, true), only(fifth, true)];
keys(
  star,
  'turn',
  [
    [0, 0],
    [LENGTH, 360],
  ],
  'straight',
);
keys(before, 'zoom', [
  [0, 1.075],
  [10, 1.04],
  [20, 1.1],
  [LENGTH, 1.075],
]);
keys(before, 'turn', [
  [0, 2.5],
  [8, -3],
  [24, 4],
  [LENGTH, 2.5],
]);

export const STEPS: Step[] = [
  {
    title: 'Start with one node',
    text: 'A node does one small thing and shows you the result. This one draws a star.',
    flow: plain[0],
  },
  {
    title: 'Wire it to another',
    text: 'Drag from one node to the next. The star goes into the colors, and comes out painted.',
    flow: plain[1],
  },
  {
    title: 'Let the music move it',
    text: 'A dotted wire turns a setting for you. Here the bass decides how big the star is.',
    flow: plain[2],
  },
  {
    title: 'Feed it back to itself',
    text:
      'Take the picture from a moment ago, make it a little larger, and put it behind the new one. Now ' +
      'it leaves a trail.',
    flow: plain[3],
  },
  { title: 'Keep going', text: 'Mirrors, then a glow. Nine nodes, and not a line of code.', flow: plain[4] },
  {
    title: 'Change it over time',
    text:
      'Every setting can have keys on the timeline. ' +
      'The star turns, and the trail winds one way and then the other.',
    flow: only(fifth, true),
  },
];
