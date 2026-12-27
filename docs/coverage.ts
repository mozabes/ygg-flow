/**
 * Which of TouchDesigner's operators ygg-flow can stand in for. `docs/touchdesigner.json` has its list,
 * from docs.derivative.ca. What isn't here is missing. A `.toe` converter can start from this table.
 *
 * `yes`: what people mostly use it for works the same. `partly`: a part of it does, and `note` says which.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';

type Match = [how: 'yes' | 'partly', node: string, note?: string];
const EDITOR = 'editor';
const MATCHES: Record<string, Record<string, Match>> = {
  TOP: {
    'Movie File In': ['partly', 'video', 'Images and videos that the browser plays. No image sequences or trims'], 'Video Device In': ['yes', 'camera'], 'Movie File Out': ['partly', 'record', 'MP4 of the timeline, not of live playing'],
    Ramp: ['yes', 'gradient', 'Three colors'], Constant: ['yes', 'gradient', 'With the same color three times'], Noise: ['yes', 'noise'], Level: ['yes', 'color'], Transform: ['yes', 'transform'], Flip: ['partly', 'transform', 'Turning, no mirroring'],
    Over: ['yes', 'blend'], Under: ['yes', 'blend'], Add: ['yes', 'blend'], Multiply: ['yes', 'blend'], Screen: ['yes', 'blend'], Difference: ['yes', 'blend'], Inside: ['yes', 'blend', 'Cut out by'], Composite: ['partly', 'layers', 'Four images, and Blend has 8 modes'], Cross: ['yes', 'blend', 'Over, with an amount'],
    Text: ['yes', 'text'], Blur: ['yes', 'blur'], Bloom: ['partly', 'blur', 'Glow, without a threshold of its own'], Render: ['yes', 'render'], 'Render Simple': ['yes', 'render'], Switch: ['yes', 'switch', 'Up to 4'], Feedback: ['yes', 'feedback'],
    Displace: ['yes', 'warp', 'By an image'], Mirror: ['partly', 'warp', 'Mirrors makes a kaleidoscope'], 'Lens Distort': ['partly', 'warp', 'Bulge'], Edge: ['yes', 'edges'], Threshold: ['yes', 'threshold'], 'Chroma Key': ['yes', 'removeColor'],
    'HSV Adjust': ['yes', 'color'], Monochrome: ['yes', 'color', 'No saturation'], GLSL: ['yes', 'shader', 'In WGSL, with four images and three signals'], 'GLSL Multi': ['yes', 'shader', 'Four images and three signals'], Function: ['partly', 'shader', 'As code'], Math: ['partly', 'shader', 'As code'],
    Limit: ['partly', 'shader', 'As code'], Tile: ['yes', 'tiles'], Fit: ['partly', 'picture', 'On the sources'], Matte: ['partly', 'blend', 'Cut out by, without a third image'], 'Point File In': ['partly', 'pointsFromTable', 'From a CSV'], SVG: ['yes', 'svg', 'Or Image, as a picture'],
    'Luma Level': ['partly', 'color'], 'Channel Mix': ['partly', 'shader', 'As code'], 'RGB Key': ['partly', 'removeColor'], 'HSV to RGB': ['partly', 'shader', 'As code'], 'RGB to HSV': ['partly', 'shader', 'As code'], Emboss: ['partly', 'shader', 'As code'],
    Circle: ['yes', 'flat', 'And polygons'], Rectangle: ['yes', 'flat'], 'Anti Alias': ['partly', 'render', 'Render always smooths its edges'], Analyze: ['partly', 'sample', 'One place, not the whole image'], Null: ['yes', EDITOR, 'A node can feed many, so it isn’t needed'], Select: ['yes', EDITOR, 'A wire can go anywhere'],
    In: ['yes', EDITOR, 'A group shows any input'], Out: ['yes', EDITOR, 'A group shows any output'], 'OP Viewer': ['yes', EDITOR, 'Every node shows what it makes'],
    'Screen Grab': ['yes', 'window', 'A window, tab or screen that you choose'],
    Layer: ['partly', 'layers', 'Four images'],
    Lookup: ['yes', 'recolor', 'Four colors by brightness'],
    Crop: ['yes', 'crop'],
    'Time Machine': ['yes', 'frames', 'By an image'], 'Texture 3D': ['partly', 'frames', 'Any moment of the last seconds'], Cache: ['yes', 'frames'], 'Cache Select': ['yes', 'frames', 'One moment'],
  },
  CHOP: {
    'Leap Motion': ['partly', 'hands', 'From any camera'], Kinect: ['partly', 'body', 'From any camera, one person'], 'Kinect Azure': ['partly', 'body', 'From any camera, one person'],
    Constant: ['yes', 'slider', 'Or a Formula with a line for each channel'], Pattern: ['yes', 'wave', 'Many channels, spread'], LFO: ['yes', 'wave'], Wave: ['yes', 'wave'], Noise: ['yes', 'noise'], Math: ['yes', 'math'], Logic: ['yes', 'logic'], Lag: ['yes', 'smooth'], Filter: ['yes', 'smooth'], Speed: ['yes', 'accumulate'], Count: ['yes', 'count'],
    Limit: ['yes', 'remap', 'Stay in range'], Delay: ['yes', 'delay'], Hold: ['yes', 'hold'], Merge: ['yes', 'mix', 'Side by side'], Join: ['partly', 'mix', 'Side by side, not one after the other'], Blend: ['yes', 'mix'], Cross: ['yes', 'mix'], Switch: ['yes', 'switch', 'Up to 4'], Expression: ['yes', 'formula'], Function: ['yes', 'formula'],
    'Audio Device In': ['yes', 'microphone', 'And Tab sound, for what another tab plays'], 'Audio File In': ['yes', 'audio'], 'Audio Play': ['partly', 'audio', 'In step with the timeline, not from an event'], 'Audio Movie': ['partly', 'audio', 'The video’s file in an Audio file node'], 'Audio Device Out': ['yes', 'speaker'], 'Audio Spectrum': ['yes', 'spectrum'], 'Audio File Out': ['partly', 'record', 'In the MP4'],
    'Audio Oscillator': ['yes', 'tone'], Analyze: ['yes', 'overTime', 'And Channels, across channels'], Beat: ['yes', 'time'], Trigger: ['yes', 'envelope'], Envelope: ['partly', 'spectrum', 'With one band'], Event: ['partly', 'envelope'], Pulse: ['partly', 'time', 'The Beat output'], Timeline: ['yes', 'time'], Clock: ['yes', 'clock'], Timer: ['yes', 'timer'],
    Keyframe: ['yes', EDITOR, 'Keys on any number'], Trail: ['yes', EDITOR, 'Every signal shows its last seconds'], 'Mouse In': ['yes', 'mouse', 'Over the output'], 'Keyboard In': ['yes', 'keyboard'], 'MIDI In': ['yes', 'midi', 'Notes and one knob for each node'], 'MIDI In Map': ['partly', 'midi'],
    'TOP to': ['partly', 'sample', 'One place'], 'DAT to': ['yes', 'sample', 'A column'], 'SOP to': ['partly', EDITOR, 'Points and meshes go straight into other nodes'], Slope: ['yes', 'change'], Select: ['partly', 'channels', 'By number, not by name'], Delete: ['partly', 'channels', 'Those that stay'], Shuffle: ['partly', 'formula'], Reorder: ['partly', 'formula'], Spring: ['yes', 'spring'],
    'S Curve': ['partly', 'formula', 'smoothstep'], Extend: ['partly', 'audio', 'Loop'], Fan: ['partly', 'logic'], Null: ['yes', EDITOR], In: ['yes', EDITOR], Out: ['yes', EDITOR], Bind: ['yes', EDITOR, 'Drives'], Parameter: ['partly', EDITOR, 'Drives'], Perform: ['partly', EDITOR, 'Frames a second, on the timeline'], Record: ['partly', 'record'],
    Joystick: ['yes', 'gamepad'],
    'Audio Filter': ['yes', 'soundFilter'],
    Panel: ['partly', 'button', 'Button, Slider and Pad'],
  },
  SOP: {
    Circle: ['partly', 'shapes', 'A flat cylinder'], Sphere: ['yes', 'shapes'], Torus: ['yes', 'shapes', 'Ring'], Grid: ['yes', 'shapes', 'Sheet, or the Grid node for points'], Box: ['yes', 'shapes'], Tube: ['yes', 'shapes', 'Cylinder and Cone'], Rectangle: ['yes', 'shapes', 'Sheet'], Noise: ['yes', 'deform'], Twist: ['yes', 'deform'],
    Copy: ['yes', 'copies'], Sprinkle: ['yes', 'scatter'], Particle: ['yes', 'emit'], Force: ['partly', 'push'], 'File In': ['partly', 'model', 'glTF only'], Trail: ['yes', 'trails', 'For points, with Tube for a mesh'], Transform: ['yes', 'moveMesh'], Switch: ['yes', 'switch', 'Up to 4'], Merge: ['yes', 'joinMeshes'],
    'DAT to': ['yes', 'pointsFromTable'], 'CHOP to': ['partly', 'grid', 'Raised by a signal'], Null: ['yes', EDITOR], In: ['yes', EDITOR], Out: ['yes', EDITOR], Select: ['yes', EDITOR], 'Object Merge': ['partly', 'render', 'Two meshes'], Material: ['yes', 'material'], Extrude: ['yes', 'extrude'], Text: ['yes', 'extrude', 'With Text shape'], Trace: ['partly', 'extrude', 'From shapes, not from an image'], Subdivide: ['partly', 'shapes', 'Detail'],
    Sweep: ['yes', 'sweep'],
    Wireframe: ['yes', 'wireframe'],
    Texture: ['partly', 'wrap', 'With the shape’s own way of laying it on'],
  },
  POP: {
    Box: ['yes', 'scatter'], Sphere: ['yes', 'scatter'], Circle: ['yes', 'scatter', 'Disc'], Grid: ['yes', 'grid'], Plane: ['yes', 'grid'], 'Point Generator': ['yes', 'scatter'], GLSL: ['yes', 'shaderPoints', 'In WGSL'], 'GLSL Create': ['yes', 'shaderPoints', 'Without points going in'], Sprinkle: ['yes', 'scatter', 'On a mesh'], Particle: ['yes', 'emit'], 'Force Radial': ['partly', 'push', 'Pull home, Swirl and Burst'],
    Noise: ['partly', 'push', 'Wander'], Trail: ['yes', 'trails'], Copy: ['yes', 'copies'], 'DAT to': ['yes', 'pointsFromTable'], 'TOP to': ['yes', 'pointsFromImage'], 'CHOP to': ['partly', 'grid', 'Raised by a signal'], 'Point File In': ['partly', 'pointsFromTable', 'From a CSV'], Switch: ['yes', 'switch', 'Up to 4'], Null: ['yes', EDITOR], In: ['yes', EDITOR], Out: ['yes', EDITOR], Select: ['yes', EDITOR],
    Random: ['partly', 'scatter', 'Vary the size'], Feedback: ['partly', 'push', 'It remembers where points were'], Pattern: ['partly', 'grid'], 'Lookup Texture': ['partly', 'pointsFromImage'],
    Transform: ['yes', 'movePoints'],
    Merge: ['yes', 'joinPoints'],
    Proximity: ['yes', 'links'],
  },
  DAT: {
    Table: ['yes', 'table'], 'File In': ['yes', 'table', 'CSV and JSON'], 'Web Client': ['partly', 'table', 'Reads an address, once or every so often'], Web: ['partly', 'table'], JSON: ['partly', 'table', 'The first list in it'], Sort: ['yes', 'sort'], Merge: ['partly', 'join', 'Side by side, where a column is the same'], Select: ['partly', 'filter', 'Rows, not columns'],
    Lookup: ['partly', 'join'], Text: ['partly', 'text', 'Straight to an image'], 'Keyboard In': ['yes', 'keyboard'], 'MIDI In': ['partly', 'midi'], 'MIDI Event': ['partly', 'midi'], 'CHOP Execute': ['partly', 'logic', 'An event when it turns on. No scripts'], Evaluate: ['partly', 'formula'], Error: ['yes', EDITOR, 'Shown on the node'],
    Switch: ['yes', 'switch', 'Up to 4'], Null: ['yes', EDITOR], In: ['yes', EDITOR], Out: ['yes', EDITOR],
    WebSocket: ['partly', 'messages', 'Numbers in, nothing out'],
  },
  COMP: {
    Base: ['yes', EDITOR, 'Groups'], Container: ['partly', EDITOR, 'Groups, without a panel of their own'], Animation: ['yes', EDITOR, 'The timeline'], Time: ['partly', EDITOR, 'A clip has its own time'], Geometry: ['yes', 'render'], Camera: ['yes', 'render'], Light: ['yes', 'light', 'Shadows from the light of Render only'], 'Environment Light': ['yes', 'render', 'An image around'], 'Ambient Light': ['yes', 'render', 'Light in shadows'], 'GlTF In': ['partly', 'model', 'Its shape, without its materials or motion'],
    Window: ['yes', EDITOR, 'Show'], Select: ['yes', EDITOR], Null: ['yes', EDITOR], Parameter: ['partly', EDITOR, 'A group shows any setting'], Text: ['yes', 'text'], 'Geo Text': ['yes', 'extrude', 'With Text shape'], 'OP Viewer': ['yes', EDITOR],
    Button: ['yes', 'button'],
    Slider: ['yes', 'slider', 'And Pad for two at once'],
    Annotate: ['yes', 'note'],
    Replicator: ['yes', 'repeat', 'With a number of copies, not a row of a table for each'],
  },
  MAT: {
    Phong: ['yes', 'render'], Constant: ['partly', 'render', 'Light in shadows at 1'], 'Point Sprite': ['yes', 'render', 'Points'], PBR: ['yes', 'material', 'One roughness for a whole mesh, without maps'], GLSL: ['partly', 'shader', 'On the image, not on a mesh'],
    Wireframe: ['yes', 'wireframe', 'As a mesh'],
  },
};
const NAMES: Record<string, string> = { TOP: 'Images (TOPs)', CHOP: 'Signals (CHOPs)', SOP: 'Meshes (SOPs)', POP: 'Points (POPs)', DAT: 'Tables and text (DATs)', COMP: 'Components (COMPs)', MAT: 'Materials (MATs)' };

const all: Record<string, string[]> = JSON.parse(readFileSync('docs/touchdesigner.json', 'utf8'));
const lines = ['# What of TouchDesigner is covered', '', 'Generated by `npm run coverage` from `docs/coverage.ts`. The operators are those on docs.derivative.ca in December 2026.',
  'This says what a node is for, not that every option is there. Nobody has compared them side by side in TouchDesigner.', '', '| | Yes | Partly | Missing | All |', '|---|---|---|---|---|'];
const parts: string[] = [], sum = [0, 0, 0, 0];
for (const [family, names] of Object.entries(all)) {
  const matches = MATCHES[family] ?? {};
  for (const [name, [, node]] of Object.entries(matches)) {
    if (!names.includes(name)) { console.warn(`${family} has no ${name}`); delete matches[name]; }
    if (node !== EDITOR && !KINDS.has(node)) throw new Error(`There is no node ${node}, for ${name}.`);
  }
  const of = (how: string) => Object.values(matches).filter((it) => it[0] === how).length;
  const counts = [of('yes'), of('partly'), names.length - Object.keys(matches).length, names.length];
  counts.forEach((it, i) => { sum[i] += it; });
  lines.push(`| ${NAMES[family]} | ${counts.join(' | ')} |`);
  parts.push('', `## ${NAMES[family]}`, '', '| Theirs | Here | |', '|---|---|---|');
  for (const name of names) {
    const it = matches[name];
    if (it) parts.push(`| ${name} | ${it[1] === EDITOR ? 'In the editor' : KINDS.get(it[1])!.label} | ${[it[0] === 'partly' ? 'Partly' : '', it[2]].filter(Boolean).join('. ')} |`);
  }
  parts.push('', `Missing: ${names.filter((it) => !matches[it]).join(', ')}.`);
}
lines.push(`| All | ${sum.join(' | ')} |`);
writeFileSync('docs/coverage.md', `${[...lines, ...parts].join('\n')}\n`);
console.log(lines.slice(5).join('\n'));
