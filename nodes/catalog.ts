/**
 * Every node: what goes in, what comes out, and its settings. The editor draws nodes from this, and
 * `scripts/generate.ts` makes the engine's half of it, so the two can't disagree.
 */
export type Wire = 'signal' | 'event' | 'image' | 'shape' | 'points' | 'mesh' | 'table';
export type Port = { name: string; type: Wire | 'any'; optional?: boolean };

export type Setting =
  | {
      key: string;
      label: string;
      kind: 'number';
      value: number;
      min: number;
      max: number;
      step: number;
      help?: string;
      /** It can't be driven, or have keys. */ isFixed?: boolean;
    }
  | { key: string; label: string; kind: 'choice'; value: number; options: string[]; help?: string }
  | { key: string; label: string; kind: 'toggle'; value: number; help?: string }
  | { key: string; label: string; kind: 'color'; value: [number, number, number]; help?: string }
  | { key: string; label: string; kind: 'text' | 'code' | 'column'; value: string; help?: string }
  | { key: string; label: string; kind: 'file'; value: string; accept: string; help?: string };

export const GROUPS = [
  'Sources',
  'Signals',
  'Images',
  'Shapes',
  'Points and meshes',
  'Tables',
  'Repeat',
  'Code',
  'Output',
  'Notes',
] as const;
export type Group = (typeof GROUPS)[number];

export interface NodeKind {
  kind: string;
  label: string;
  group: Group;
  about: string;
  inputs: Port[];
  outputs: Port[];
  settings: Setting[];
  /** The order in which the inputs are shown, when it isn't the engine's. */
  shown?: number[];
}

const num = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 0.01,
  help?: string,
): Setting => ({ key, label, kind: 'number', value, min, max, step, help });
const whole = (key: string, label: string, value: number, min: number, max: number, help?: string): Setting =>
  num(key, label, value, min, max, 1, help);
const choice = (key: string, label: string, options: string[], value = 0, help?: string): Setting => ({
  key,
  label,
  kind: 'choice',
  value,
  options,
  help,
});
const toggle = (key: string, label: string, value: boolean, help?: string): Setting => ({
  key,
  label,
  kind: 'toggle',
  value: value ? 1 : 0,
  help,
});
const color = (key: string, label: string, hex: string): Setting => ({ key, label, kind: 'color', value: rgb(hex) });
const text = (key: string, label: string, value = '', help?: string): Setting => ({
  key,
  label,
  kind: 'text',
  value,
  help,
});
const code = (key: string, label: string, value: string, help?: string): Setting => ({
  key,
  label,
  kind: 'code',
  value,
  help,
});
const column = (key: string, label: string, value = '', help?: string): Setting => ({
  key,
  label,
  kind: 'column',
  value,
  help,
});
const file = (accept: string, value = '', help?: string, label = 'File'): Setting => ({
  key: 'file',
  label,
  kind: 'file',
  value,
  accept,
  help,
});

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hex = (c: readonly number[]) =>
  '#' +
  c
    .slice(0, 3)
    .map((it) =>
      Math.round(Math.min(1, Math.max(0, it)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

/** How a shape is laid over what is below it. They have the numbers that the ygga format gives them. */
export const BLENDS = [
  'Normal',
  'Multiply',
  'Screen',
  'Overlay',
  'Darken',
  'Lighten',
  'Color dodge',
  'Color burn',
  'Hard light',
  'Soft light',
  'Difference',
  'Exclusion',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
];
const PLACE: Setting[] = [num('x', 'Across', 0, -2, 2), num('y', 'Up', 0, -2, 2), num('turn', 'Turn', 0, -360, 360, 1)];
/** The fonts that come along, for shapes of words. New ones go at the end, as projects keep the number. */
export const FONTS = [
  'Inter',
  'Inter, bold',
  'Anton',
  'Space Grotesk, bold',
  'Playfair Display, bold',
  'JetBrains Mono, bold',
  'Pacifico',
];
const FIT = ['Fit inside', 'Fill', 'Stretch'];

/** The types of the Chart node. New ones go at the end, as projects keep the number. */
export const CHARTS = [
  'Bars',
  'Stacked bars',
  'Lollipops',
  'Lines',
  'Areas',
  'Stream',
  'Dots',
  'Honeycomb',
  'Contours',
  'Donut',
  'Rose',
  'Rings',
  'Radar',
  'Gauge',
  'Bubbles',
  'Blocks',
  'Histogram',
  'Violins',
  'Swarm',
  'Ridges',
  'Horizon',
  'Surface',
  'Funnel',
] as const;

export const SHADER = `// Called for each pixel. uv goes from 0 to 1, with 0, 0 at the top left.
// a(uv) and b(uv) read the images. time is in seconds, and x, y, z, w are the settings.
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0);
  let d = length(p);
  let rings = 0.5 + 0.5 * sin(d * 40.0 * (0.2 + x) - time * 3.0);
  return vec4f(mix(vec3f(0.05, 0.1, 0.3), vec3f(1.0, 0.5, 0.3), rings) * (1.0 - d), 1.0);
}`;

/** What Points by shader starts with. */
export const POINT_SHADER = `// Called for each point in each frame, on the graphics card.
// last is the point as this left it a frame ago, and i is its number.
// is_new is true for its first frame. x, y, z and w are the settings.
fn point(last: Point, i: u32) -> Point {
  var p = last;
  if is_new {
    let around = random(i, 1u) * 6.2832; let up = random(i, 2u) * 2.0 - 1.0;
    let out = sqrt(1.0 - up * up);
    p.at = vec3f(cos(around) * out, up, sin(around) * out) * (0.3 + 0.9 * random(i, 3u));
  }
  // It goes along with a current, and is pulled back to a ball.
  let home = -p.at * max(length(p.at) - 1.1, 0.0) * 2.0;
  let wanted = curl(p.at * (0.6 + x) + time * 0.05) * 0.5 + home;
  p.speed = mix(p.speed, wanted, 1.0 - exp(-dt * 4.0));
  p.at += p.speed * dt;
  p.size = 0.25 + 0.35 * p.random;
  p.color = vec4f(mix(vec3f(0.1, 0.35, 1.0), vec3f(1.0, 0.4, 0.2), smoothstep(0.1, 0.9, length(p.speed))), 0.35);
  return p;
}`;

/** What Material by shader starts with. */
export const SURFACE_SHADER = `// Called for each spot of the mesh that is seen. it has what it would look like, and
// what comes back is shown.
// Leave out shape to keep the mesh as it is. x, y, z and w are the settings.
fn shape(at: vec3f, normal: vec3f, uv: vec2f) -> vec3f {
  return at + normal * noise(at * 2.5 + time * 0.3) * 0.25 * x;
}
fn surface(it: Surface) -> Surface {
  var s = it;
  // Bands along the relief, colored by how much they face you.
  let bands = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(noise(it.at * 2.5 + time * 0.3) * 24.0));
  let edge = pow(1.0 - abs(dot(it.normal, it.to_eye)), 3.0);
  s.color = mix(vec3f(0.02, 0.05, 0.12), 0.5 + 0.5 * cos(6.2832 * (edge + vec3f(0.0, 0.33, 0.67))), bands);
  s.rough = mix(0.6, 0.12, bands);
  s.metal = bands;
  s.glow = vec3f(1.0, 0.45, 0.2) * edge * (1.0 - bands) * 3.0;
  return s;
}`;

/** What Move by formula starts with. */
export const MOVE_FORMULA = 'zoom = 1.01 + 0.02 * far\nturn = 1.5 * sin(far * 6 - t)\nlight = 0.97';

export const CATALOG: NodeKind[] = [
  // ── Sources ──
  {
    kind: 'slider',
    label: 'Slider',
    group: 'Sources',
    about: 'A number that you set by hand, on the node or in the controls.',
    inputs: [],
    outputs: [{ name: 'Value', type: 'signal' }],
    settings: [
      num('value', 'Value', 0.5, -1000, 1000, 0.001),
      num('low', 'From', 0, -1000, 1000),
      num('high', 'To', 1, -1000, 1000),
    ],
  },
  {
    kind: 'button',
    label: 'Button',
    group: 'Sources',
    about: 'An event when you press it, on the node or in the controls.',
    inputs: [],
    outputs: [
      { name: 'Held', type: 'signal' },
      { name: 'Press', type: 'event' },
    ],
    settings: [],
  },
  {
    kind: 'pad',
    label: 'Pad',
    group: 'Sources',
    about: 'Two numbers from one place that you drag, from -1 to 1.',
    inputs: [],
    outputs: [{ name: 'Place', type: 'signal' }],
    settings: [num('x', 'Across', 0, -1, 1), num('y', 'Up', 0, -1, 1)],
  },
  {
    kind: 'time',
    label: 'Time',
    group: 'Sources',
    about: 'Where the timeline is, and its beats.',
    inputs: [],
    outputs: [
      { name: 'Time', type: 'signal' },
      { name: 'Beat', type: 'event' },
    ],
    settings: [num('tempo', 'Beats a minute', 120, 20, 240, 0.1)],
  },
  {
    kind: 'mouse',
    label: 'Mouse',
    group: 'Sources',
    about: 'The pointer over the output, from -1 to 1.',
    inputs: [],
    outputs: [
      { name: 'Place', type: 'signal' },
      { name: 'Press', type: 'event' },
    ],
    settings: [],
  },
  {
    kind: 'keyboard',
    label: 'Keyboard',
    group: 'Sources',
    about: 'Keys as signals: 1 while a key is held.',
    inputs: [],
    outputs: [
      { name: 'Held', type: 'signal' },
      { name: 'Press', type: 'event' },
    ],
    settings: [text('keys', 'Keys', 'a s d f', 'With spaces between them. One channel each.')],
  },
  {
    kind: 'gamepad',
    label: 'Gamepad',
    group: 'Sources',
    about: 'The sticks and buttons of a game controller.',
    inputs: [],
    outputs: [
      { name: 'Sticks', type: 'signal' },
      { name: 'Press', type: 'event' },
    ],
    settings: [whole('which', 'Which one', 1, 1, 4)],
  },
  {
    kind: 'clock',
    label: 'Clock',
    group: 'Sources',
    about: 'The real time of day.',
    inputs: [],
    outputs: [
      { name: 'Time', type: 'signal' },
      { name: 'Second', type: 'event' },
    ],
    settings: [],
  },
  {
    kind: 'messages',
    label: 'Messages',
    group: 'Sources',
    about: 'Numbers that another program sends to a WebSocket.',
    inputs: [],
    outputs: [
      { name: 'Numbers', type: 'signal' },
      { name: 'Message', type: 'event' },
    ],
    settings: [
      text(
        'url',
        'Address',
        '',
        'Such as ws://localhost:8080. Each message is numbers with spaces between them, or JSON.',
      ),
    ],
  },
  {
    kind: 'tone',
    label: 'Tone',
    group: 'Sources',
    about: 'A sound of one pitch.',
    inputs: [],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [
      choice('shape', 'Shape', ['Soft', 'Hollow', 'Bright', 'Buzzing', 'Hiss']),
      num('note', 'Note', 57, 0, 127, 0.01, '60 is the C in the middle of a piano, and 12 is an octave.'),
      num('volume', 'Volume', 0.3, 0, 1),
    ],
  },
  {
    kind: 'microphone',
    label: 'Microphone',
    group: 'Sources',
    about: 'Sound as it comes in.',
    inputs: [],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [num('gain', 'Gain', 1, 0, 8)],
  },
  {
    kind: 'tabSound',
    label: 'Tab sound',
    group: 'Sources',
    about: 'What another browser tab plays, such as music or a video.',
    inputs: [],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [num('gain', 'Gain', 1, 0, 8)],
  },
  {
    kind: 'audio',
    label: 'Audio file',
    group: 'Sources',
    about: 'Sound from a file, in step with the timeline.',
    inputs: [],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [file('audio/*,video/*'), num('gain', 'Gain', 1, 0, 4), toggle('loop', 'Loop', true)],
  },
  {
    kind: 'camera',
    label: 'Camera',
    group: 'Sources',
    about: 'Live video from a webcam.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [choice('fit', 'Fit', FIT, 1), toggle('mirror', 'Mirror', true)],
  },
  {
    kind: 'window',
    label: 'Window',
    group: 'Sources',
    about: 'Another window or screen, as it is now.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [choice('fit', 'Fit', FIT)],
  },
  {
    kind: 'picture',
    label: 'Image',
    group: 'Sources',
    about: 'A picture from a file.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [file('image/*'), choice('fit', 'Fit', FIT)],
  },
  {
    kind: 'video',
    label: 'Video',
    group: 'Sources',
    about: 'A video, in step with the timeline.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      file('video/*'),
      choice('fit', 'Fit', FIT),
      num('speed', 'Speed', 1, 0, 4),
      toggle('loop', 'Loop', true),
    ],
  },
  {
    kind: 'midi',
    label: 'MIDI',
    group: 'Sources',
    about: 'Notes and knobs from a MIDI device.',
    inputs: [],
    outputs: [
      { name: 'Note', type: 'signal' },
      { name: 'Press', type: 'event' },
    ],
    settings: [
      whole('channel', 'Channel', 0, 0, 16, '0 listens to all of them.'),
      whole('knob', 'Knob number', 1, 0, 127),
    ],
  },
  {
    kind: 'table',
    label: 'Table',
    group: 'Sources',
    about: 'Rows from a CSV or JSON file, a web address or typed in.',
    inputs: [],
    outputs: [{ name: 'Table', type: 'table' }],
    settings: [
      choice('from', 'From', ['Typed in', 'File', 'Web address']),
      code('rows', 'Rows', 'name,value\nMon,3\nTue,7\nWed,5\nThu,9\nFri,6', 'CSV, with names in the first row.'),
      file('.csv,.tsv,.json,text/csv,application/json'),
      text('url', 'Web address'),
      num('refresh', 'Load again after', 0, 0, 3600, 1, 'In seconds. 0 loads it once.'),
    ],
  },
  {
    kind: 'wave',
    label: 'Wave',
    group: 'Sources',
    about: 'A number that goes up and down.',
    inputs: [],
    outputs: [{ name: 'Wave', type: 'signal' }],
    settings: [
      choice('shape', 'Shape', ['Sine', 'Triangle', 'Saw', 'Square']),
      num('speed', 'Times a second', 0.25, 0, 20),
      num('low', 'Low', 0, -10, 10),
      num('high', 'High', 1, -10, 10),
      num('phase', 'Start', 0, 0, 1),
      whole('channels', 'Channels', 1, 1, 64),
      num('spread', 'Spread', 0.1, 0, 1, 0.01, 'How far apart the channels start.'),
    ],
  },
  {
    kind: 'noise',
    label: 'Noise',
    group: 'Sources',
    about: 'Smooth randomness, as a signal and as an image.',
    inputs: [],
    outputs: [
      { name: 'Image', type: 'image' },
      { name: 'Signal', type: 'signal' },
    ],
    settings: [
      num('scale', 'Scale', 3, 0.1, 30),
      num('speed', 'Speed', 0.3, 0, 5),
      whole('detail', 'Detail', 3, 1, 7),
      num('contrast', 'Contrast', 1, 0, 4),
      num('low', 'Low', 0, -10, 10),
      num('high', 'High', 1, -10, 10),
      whole('channels', 'Channels', 1, 1, 64),
      whole('seed', 'Seed', 1, 0, 999),
      toggle('color', 'Color', false),
    ],
  },
  {
    kind: 'animation',
    label: 'Animation',
    group: 'Sources',
    about: 'A ygga file. A signal can drive one of its layers, and an image can replace a picture in it.',
    inputs: [
      { name: 'Value', type: 'signal', optional: true },
      { name: 'Picture', type: 'image', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      file('.yggab,.yggabz'),
      num('speed', 'Speed', 1, 0, 4),
      toggle('loop', 'Loop', true),
      choice('fit', 'Fit', FIT.slice(0, 2)),
      text('layer', 'Layer to drive'),
      text('property', 'Property', 'transform.scale', 'Such as transform.rotation or transform.opacity.'),
    ],
  },
  {
    kind: 'text',
    label: 'Text',
    group: 'Sources',
    about: 'Words as an image. {1} shows the first channel of the signal.',
    inputs: [{ name: 'Numbers', type: 'signal', optional: true }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      code('text', 'Text', 'Hello'),
      num('size', 'Size', 0.25, 0.01, 1),
      whole('weight', 'Weight', 700, 100, 900),
      text('font', 'Font', 'sans-serif'),
      color('color', 'Color', '#ffffff'),
      num('x', 'Across', 0, -1, 1),
      num('y', 'Up', 0, -1, 1),
      choice('align', 'Align', ['Left', 'Center', 'Right'], 1),
      whole('decimals', 'Decimals', 0, 0, 6),
    ],
  },
  {
    kind: 'gradient',
    label: 'Gradient',
    group: 'Sources',
    about: 'One color into another.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('shape', 'Shape', ['Straight', 'Round', 'Around']),
      color('from', 'From', '#101436'),
      color('middle', 'Middle', '#c2417c'),
      color('to', 'To', '#ffc46b'),
      num('angle', 'Angle', 90, 0, 360, 1),
      num('offset', 'Offset', 0, -1, 1),
      num('repeat', 'Repeat', 1, 0.1, 20),
    ],
  },
  {
    kind: 'flat',
    label: 'Flat shape',
    group: 'Sources',
    about: 'A circle, a box, a polygon or a star, with nothing around it.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('shape', 'Shape', ['Circle', 'Box', 'Polygon', 'Star']),
      num('size', 'Size', 0.6, 0, 3),
      num('wide', 'Width', 1, 0.05, 5, 0.01, 'Against its height.'),
      whole('sides', 'Corners', 5, 3, 24),
      num('turn', 'Turn', 0, -360, 360, 1),
      num('line', 'Line', 0, 0, 0.5, 0.001, 'How thick an outline is. 0 fills the shape.'),
      num('soft', 'Softness', 0, 0, 1),
      num('x', 'Across', 0, -2, 2),
      num('y', 'Up', 0, -2, 2),
      color('color', 'Color', '#ffc46b'),
    ],
  },
  {
    kind: 'pattern',
    label: 'Pattern',
    group: 'Sources',
    about: 'Stripes, checks, dots, rings and lines.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('shape', 'Shape', ['Stripes', 'Checks', 'Dots', 'Rings', 'Grid']),
      num('size', 'Size', 0.12, 0.005, 2, 0.001),
      num('share', 'Thickness', 0.5, 0, 1),
      num('soft', 'Softness', 0, 0, 1),
      num('turn', 'Turn', 0, -360, 360, 1),
      num('speed', 'Speed', 0.5, -10, 10),
      color('back', 'Back', '#101436'),
      color('front', 'Front', '#ffc46b'),
    ],
  },
  {
    kind: 'cells',
    label: 'Cells',
    group: 'Sources',
    about: 'Cells that grow around moving points, like skin or stained glass.',
    inputs: [],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'Show', ['Colors', 'Borders', 'Distance']),
      num('scale', 'Scale', 7, 0.5, 60),
      num('speed', 'Speed', 0.4, 0, 5),
      num('even', 'Unevenness', 1, 0, 1),
      num('width', 'Border', 0.06, 0, 0.5, 0.001),
      color('low', 'Color', '#1b2a6b'),
      color('high', 'Other color', '#ff7a90'),
      color('line', 'Border color', '#05070d'),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },

  // ── Signals ──
  {
    kind: 'math',
    label: 'Math',
    group: 'Signals',
    about: 'Two signals into one.',
    inputs: [
      { name: 'A', type: 'signal' },
      { name: 'B', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Result', type: 'signal' }],
    settings: [
      choice(
        'does',
        'Does',
        ['A + B', 'A − B', 'A × B', 'A ÷ B', 'Smaller', 'Larger', 'A to the power B', 'Difference'],
        2,
      ),
      num('b', 'B', 1, -100, 100, 0.01, 'Used when nothing is wired to B.'),
      num('add', 'Then add', 0, -100, 100),
    ],
  },
  {
    kind: 'remap',
    label: 'Remap',
    group: 'Signals',
    about: 'Moves a signal from one range to another.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      num('fromLow', 'From low', 0, -100, 100),
      num('fromHigh', 'From high', 1, -100, 100),
      num('toLow', 'To low', 0, -100, 100),
      num('toHigh', 'To high', 1, -100, 100),
      num('curve', 'Curve', 1, 0.1, 8),
      toggle('clamp', 'Stay in range', true),
    ],
  },
  {
    kind: 'smooth',
    label: 'Smooth',
    group: 'Signals',
    about: 'Takes the jitter out. Rise and fall can differ.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      num('rise', 'Rise', 0.05, 0, 5, 0.01, 'In seconds.'),
      num('fall', 'Fall', 0.3, 0, 5, 0.01, 'In seconds.'),
    ],
  },
  {
    kind: 'spring',
    label: 'Spring',
    group: 'Signals',
    about: 'Follows a signal as if on a spring, and goes past it.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('speed', 'Speed', 2, 0.1, 10, 0.01, 'Swings a second.'), num('bounce', 'Bounce', 0.7, 0, 0.98)],
  },
  {
    kind: 'channels',
    label: 'Channels',
    group: 'Signals',
    about: 'Takes some channels of a signal, or makes them one.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      choice('how', 'How', ['Keep them', 'Average', 'Largest', 'Smallest', 'Sum']),
      whole('first', 'First', 1, 1, 256),
      whole('count', 'How many', 1, 1, 256),
    ],
  },
  {
    kind: 'delay',
    label: 'Delay',
    group: 'Signals',
    about: 'The same signal, later.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('seconds', 'Seconds', 0.5, 0, 5)],
  },
  {
    kind: 'mix',
    label: 'Mix',
    group: 'Signals',
    about: 'Blends two signals, or puts their channels side by side.',
    inputs: [
      { name: 'A', type: 'signal' },
      { name: 'B', type: 'signal' },
    ],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [choice('how', 'How', ['Blend', 'Add', 'Side by side']), num('amount', 'Amount of B', 0.5, 0, 1)],
  },
  {
    kind: 'hold',
    label: 'Hold',
    group: 'Signals',
    about: 'Keeps the value that a signal had at the last event.',
    inputs: [
      { name: 'Signal', type: 'signal' },
      { name: 'When', type: 'event' },
    ],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [],
  },
  {
    kind: 'spectrum',
    label: 'Spectrum',
    group: 'Signals',
    about: 'How loud each pitch in a sound is, from low to high.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [{ name: 'Bands', type: 'signal' }],
    settings: [
      whole('bands', 'Bands', 16, 1, 512),
      num('low', 'From', 40, 20, 2000, 1, 'In hertz.'),
      num('high', 'To', 12000, 200, 20000, 1, 'In hertz.'),
      num('gain', 'Gain', 1, 0, 8),
      num('fall', 'Fall', 0.15, 0, 2, 0.01, 'In seconds.'),
      toggle(
        'along',
        'One after the other',
        false,
        'Gives one channel with a band at each place, for Points by formula.',
      ),
    ],
  },
  {
    kind: 'levels',
    label: 'Music levels',
    group: 'Signals',
    about:
      'How strong the bass, the middle and the treble are for this song: 1 is usual, and 2 is twice ' +
      'that. Quiet songs move as much as loud ones.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [
      { name: 'Now', type: 'signal' },
      { name: 'Smooth', type: 'signal' },
    ],
    settings: [
      num('usual', 'Usual is over', 12, 0.5, 60, 0.1, 'In seconds. What is usual follows the song this slowly.'),
      num('bass', 'Bass goes up to', 250, 40, 1000, 1, 'In hertz.'),
      num('treble', 'Treble starts at', 4000, 1000, 12000, 1, 'In hertz.'),
      num('rise', 'Smooth: rise', 0.06, 0, 2, 0.01, 'In seconds.'),
      num('fall', 'Smooth: fall', 0.15, 0, 5, 0.01, 'In seconds.'),
    ],
  },
  {
    kind: 'steadyWave',
    label: 'Steady wave',
    group: 'Signals',
    about: 'The wave of a sound, held still so that it can be drawn. Wire it into a Grid or a Shader.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [{ name: 'Wave', type: 'signal' }],
    settings: [
      num('length', 'Length', 12, 2, 40, 0.5, 'In milliseconds.'),
      choice(
        'how',
        'Holds still',
        ['Each side by itself', 'Both sides together', 'Not at all'],
        0,
        'Together keeps left and right in step, for a shape made of both.',
      ),
      num('gain', 'Gain', 1, 0, 20),
    ],
  },
  {
    kind: 'beat',
    label: 'Beat',
    group: 'Signals',
    about: 'Sends an event when a signal or a sound jumps up.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Beat', type: 'event' }],
    settings: [
      num('jump', 'Jump', 1.4, 1, 5, 0.01, 'How far above its usual level.'),
      num('gap', 'Shortest gap', 0.2, 0, 2, 0.01, 'In seconds.'),
      num('floor', 'Quietest', 0.05, 0, 1),
    ],
  },
  {
    kind: 'envelope',
    label: 'Envelope',
    group: 'Signals',
    about: 'A rise and fall after each event.',
    inputs: [{ name: 'Event', type: 'event' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      num('rise', 'Rise', 0.02, 0, 5),
      num('stay', 'Stay', 0, 0, 5),
      num('fall', 'Fall', 0.5, 0, 10),
      num('curve', 'Curve', 2, 0.2, 8),
    ],
  },
  {
    kind: 'count',
    label: 'Count',
    group: 'Signals',
    about: 'Counts events.',
    inputs: [
      { name: 'Event', type: 'event' },
      { name: 'Start over', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Count', type: 'signal' }],
    settings: [whole('until', 'Start over at', 0, 0, 1000, '0 never does.'), num('step', 'Step', 1, -10, 10)],
  },
  {
    kind: 'accumulate',
    label: 'Accumulate',
    group: 'Signals',
    about: 'Adds a signal up over time: a speed becomes a place.',
    inputs: [
      { name: 'Speed', type: 'signal' },
      { name: 'Start over', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Place', type: 'signal' }],
    settings: [num('times', 'Times', 1, -10, 10), num('wrap', 'Start over at', 0, 0, 1000, 0.1, '0 never does.')],
  },
  {
    kind: 'logic',
    label: 'Logic',
    group: 'Signals',
    about: 'Yes or no, as 1 or 0. It also sends an event when it turns to yes.',
    inputs: [
      { name: 'A', type: 'signal' },
      { name: 'B', type: 'signal', optional: true },
    ],
    outputs: [
      { name: 'Yes', type: 'signal' },
      { name: 'Turned on', type: 'event' },
    ],
    settings: [
      choice('test', 'Yes if', ['A is more than B', 'A is less than B', 'Both are on', 'Either is on', 'A is off']),
      num('b', 'B', 0.5, -100, 100, 0.01, 'Used when nothing is wired to B.'),
    ],
  },
  {
    kind: 'switch',
    label: 'Switch',
    group: 'Signals',
    about: 'Lets one of up to four through, of any type.',
    inputs: [
      { name: '1', type: 'any' },
      { name: '2', type: 'any', optional: true },
      { name: '3', type: 'any', optional: true },
      { name: '4', type: 'any', optional: true },
    ],
    outputs: [{ name: 'Chosen', type: 'any' }],
    settings: [num('which', 'Which', 1, 1, 4, 0.01, 'A driven number goes around: 5 is the first again.')],
  },
  {
    kind: 'sample',
    label: 'Sample',
    group: 'Signals',
    about: 'Numbers from one place in an image, or from a table.',
    inputs: [{ name: 'From', type: 'any' }],
    outputs: [{ name: 'Numbers', type: 'signal' }],
    settings: [
      num('x', 'Across', 0, -1, 1),
      num('y', 'Up', 0, -1, 1),
      column('column', 'Column', '', 'For a table.'),
      num('row', 'Row', 0, 0, 1000, 0.01, 'For a table. 0 gives each row a channel.'),
    ],
  },
  {
    kind: 'steps',
    label: 'Steps',
    group: 'Signals',
    about: 'A pattern that goes one step on at each event. Click its squares.',
    inputs: [
      { name: 'Next', type: 'event' },
      { name: 'Restart', type: 'event', optional: true },
    ],
    outputs: [
      { name: 'Value', type: 'signal' },
      { name: 'Hit', type: 'event' },
    ],
    settings: [
      code(
        'steps',
        'Steps',
        '1 0 0 0 1 0 0 0 1 0 0 0 1 0 1 0\n0 0 1 0 0 0 1 0 0 0 1 0 0 0 1 0',
        'A line for each channel, with numbers from 0 to 1. A step above 0 is a hit.',
      ),
    ],
  },
  {
    kind: 'timer',
    label: 'Timer',
    group: 'Signals',
    about: 'Goes from 0 to 1 after an event, and says when it is there.',
    inputs: [{ name: 'Start', type: 'event' }],
    outputs: [
      { name: 'Progress', type: 'signal' },
      { name: 'Done', type: 'event' },
    ],
    settings: [
      num('seconds', 'Seconds', 1, 0.01, 600),
      choice('curve', 'Curve', ['Straight', 'Smooth', 'Slow start', 'Slow end'], 1),
      toggle('again', 'Again and again', false),
    ],
  },
  {
    kind: 'someEvents',
    label: 'Some events',
    group: 'Signals',
    about: 'Lets some events through: every few, by chance, or not too close.',
    inputs: [{ name: 'Events', type: 'event' }],
    outputs: [{ name: 'Events', type: 'event' }],
    settings: [
      whole('every', 'One in every', 1, 1, 64),
      num('chance', 'Chance', 1, 0, 1),
      num('gap', 'Shortest gap', 0, 0, 10, 0.01, 'In seconds.'),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    kind: 'either',
    label: 'Either',
    group: 'Signals',
    about: 'Events from several places as one.',
    inputs: [
      { name: 'A', type: 'event' },
      { name: 'B', type: 'event', optional: true },
      { name: 'C', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Events', type: 'event' }],
    settings: [],
  },
  {
    kind: 'change',
    label: 'Change',
    group: 'Signals',
    about: 'How fast a signal goes up or down.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('amount', 'Times', 1, -100, 100), toggle('size', 'Without direction', false)],
  },
  {
    kind: 'overTime',
    label: 'Over time',
    group: 'Signals',
    about: 'The average, highest or lowest of the last seconds.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      choice(
        'how',
        'How',
        ['Average', 'Highest', 'Lowest', 'From lowest to highest'],
        0,
        'The last one puts the signal between 0 and 1, by its own range.',
      ),
      num('seconds', 'Seconds', 2, 0.05, 60),
    ],
  },
  {
    kind: 'loudness',
    label: 'Loudness',
    group: 'Signals',
    about: 'How loud a sound is.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [{ name: 'Loudness', type: 'signal' }],
    settings: [num('gain', 'Gain', 3, 0, 50)],
  },
  {
    kind: 'soundFilter',
    label: 'Sound filter',
    group: 'Signals',
    about: 'Keeps the low, the high or the middle of a sound.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [
      choice('how', 'Keep', ['Low', 'High', 'Middle']),
      num('pitch', 'Pitch', 800, 20, 18000, 1, 'In hertz.'),
      num('ring', 'Ring', 0.2, 0, 0.98),
    ],
  },
  {
    kind: 'echo',
    label: 'Echo',
    group: 'Signals',
    about: 'A sound that comes back, softer each time.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [
      num('seconds', 'Seconds', 0.375, 0.005, 3, 0.001),
      num('keep', 'Keep', 0.5, 0, 0.95),
      num('amount', 'Amount', 0.5, 0, 1),
    ],
  },

  // ── Images ──
  {
    kind: 'blur',
    label: 'Blur',
    group: 'Images',
    about: 'Softens an image.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('size', 'Size', 0.02, 0, 0.2, 0.001),
      num('glow', 'Glow', 0, 0, 3, 0.01, 'Adds the blur to the image instead.'),
    ],
  },
  {
    kind: 'color',
    label: 'Color',
    group: 'Images',
    about: 'Brightness, contrast, hue and tint.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('brightness', 'Brightness', 1, 0, 4),
      num('contrast', 'Contrast', 1, 0, 4),
      num('saturation', 'Saturation', 1, 0, 4),
      num('hue', 'Hue', 0, -180, 180, 1),
      num('gamma', 'Gamma', 1, 0.1, 4),
      color('tint', 'Tint', '#ffffff'),
      num('invert', 'Invert', 0, 0, 1),
    ],
  },
  {
    kind: 'blend',
    label: 'Blend',
    group: 'Images',
    about: 'Puts one image on another.',
    inputs: [
      { name: 'Below', type: 'image' },
      { name: 'Above', type: 'image' },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    shown: [1, 0],
    settings: [
      choice('mode', 'Mode', ['Over', 'Add', 'Screen', 'Multiply', 'Difference', 'Lighter', 'Darker', 'Cut out by']),
      num('amount', 'Amount', 1, 0, 1),
    ],
  },
  {
    kind: 'warp',
    label: 'Warp',
    group: 'Images',
    about: 'Bends an image, by a pattern or by another image.',
    inputs: [
      { name: 'Image', type: 'image' },
      { name: 'By', type: 'image', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'How', ['By an image', 'Waves', 'Swirl', 'Bulge', 'Mirrors'], 1),
      num('amount', 'Amount', 0.1, -2, 2),
      num('scale', 'Scale', 4, 0.5, 40),
      num('speed', 'Speed', 0.5, -5, 5),
    ],
  },
  {
    kind: 'transform',
    label: 'Transform',
    group: 'Images',
    about: 'Moves, turns and scales an image.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('x', 'Across', 0, -2, 2),
      num('y', 'Up', 0, -2, 2),
      num('scale', 'Scale', 1, 0.01, 8),
      num('turn', 'Turn', 0, -360, 360, 1),
      choice('edges', 'Outside', ['Empty', 'Repeat', 'Mirror']),
      num('opacity', 'Opacity', 1, 0, 1),
    ],
  },
  {
    kind: 'threshold',
    label: 'Threshold',
    group: 'Images',
    about: 'Two colors: one for dark, one for bright.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('level', 'Level', 0.5, 0, 1),
      num('soft', 'Softness', 0.05, 0, 1),
      color('dark', 'Dark', '#000000'),
      color('bright', 'Bright', '#ffffff'),
    ],
  },
  {
    kind: 'removeColor',
    label: 'Remove color',
    group: 'Images',
    about: 'Makes one color see-through, such as a green screen.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      color('color', 'Color', '#00c040'),
      num('near', 'How near', 0.25, 0, 1),
      num('soft', 'Softness', 0.1, 0, 1),
      num('clean', 'Clean the edges', 0.8, 0, 1, 0.01, 'Takes what is left of the color out of the rest.'),
    ],
  },
  {
    kind: 'style',
    label: 'Style',
    group: 'Images',
    about: 'Pixels, dots, scan lines and other looks.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'How', ['Pixels', 'Dots', 'Scan lines', 'Few colors', 'Split colors', 'Grain', 'Dark corners']),
      num('size', 'Size', 14, 1, 120, 0.1),
      whole('steps', 'Steps', 4, 2, 16),
      num('amount', 'Amount', 1, 0, 1),
    ],
  },
  {
    kind: 'edges',
    label: 'Edges',
    group: 'Images',
    about: 'Lines where an image changes.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('strength', 'Strength', 2, 0, 20),
      num('width', 'Width', 1, 0.5, 8),
      num('over', 'Keep the image', 0, 0, 1),
      color('color', 'Color', '#ffffff'),
    ],
  },
  {
    kind: 'signalLine',
    label: 'Signal line',
    group: 'Images',
    about: 'Draws a sound or a spectrum: as a line, a ring, bars, or one side against the other.',
    inputs: [{ name: 'Signal', type: 'signal' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'As', ['A line', 'A ring', 'Left against right', 'Bars', 'Bars around a ring']),
      num('height', 'Height', 0.5, -4, 4),
      num('long', 'Length', 1, 0, 2, 0.01, '1 goes from edge to edge. For a ring, it is how large it is.'),
      num('line', 'Line', 0.004, 0.0005, 0.2, 0.0005),
      num('gap', 'Gap', 0.35, 0, 0.98),
      num('glow', 'Glow', 0.3, 0, 3),
      toggle('both', 'Up and down', false),
      color('color', 'Color', '#4fd8ff'),
      color('last', 'Other color', '#b06bff'),
      num('x', 'Across', 0, -1, 1),
      num('y', 'Up', 0, -1, 1),
      num('turned', 'Turn', 0, -360, 360, 1),
      whole('most', 'Places at most', 512, 2, 2048),
    ],
  },
  {
    kind: 'pointLine',
    label: 'Line through points',
    group: 'Images',
    about: 'A flat line from each point to the next, in their colors. 1 is half as high as the image.',
    inputs: [{ name: 'Points', type: 'points' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('line', 'Line', 0.004, 0.0005, 0.2, 0.0005),
      num('glow', 'Glow', 0, 0, 3),
      toggle('closed', 'Closed', false),
      toggle('dots', 'Only dots', false),
      whole('each', 'A new line after', 0, 0, 10000, 'So many points. 0 makes one line of all.'),
    ],
  },
  {
    kind: 'stamps',
    label: 'Stamps',
    group: 'Images',
    about: 'A flat shape at each point, or a piece of an image. 1 is half as high as the image.',
    inputs: [
      { name: 'Points', type: 'points' },
      { name: 'Image', type: 'image', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('size', 'Size', 0.1, 0, 4, 0.001),
      num('sides', 'Sides', 30, 3, 100, 1),
      num('turn', 'Turn', 0, -360, 360, 1),
      toggle('way', 'Turned the way they go', false, 'By dx and dy of a point.'),
      toggle('adds', 'Adds light', false),
      num('inner', 'Opacity in the middle', 1, 0, 1),
      num('outer', 'Opacity at the edge', 1, 0, 1),
      toggle('own', 'Another color at the edge', false),
      color('edge', 'Color at the edge', '#4f7dff'),
      num('zoom', 'Zoom of the image', 1, 0.01, 20),
      num('spin', 'Turn of the image', 0, -360, 360, 1),
      num('line', 'Border', 0, 0, 0.1, 0.0005),
      color('lineColor', 'Border color', '#ffffff'),
      num('lineOpacity', 'Border opacity', 1, 0, 1),
    ],
  },
  {
    kind: 'formulaMove',
    label: 'Move by formula',
    group: 'Images',
    about:
      'Moves each place of an image by your own math. In a loop with Feedback, it makes currents, tunnels and swirls.',
    inputs: [
      { name: 'Image', type: 'image' },
      { name: 'A', type: 'signal', optional: true },
      { name: 'B', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      code(
        'code',
        'Formula',
        MOVE_FORMULA,
        'Lines called zoom, turn, across, up, wide, high and light say what happens at each place. x and ' +
          'y go from -1 to 1, far is how far it is from the middle, and angle goes around it. a and b are ' +
          'the inputs, a2 is the second channel of a, and t is the time. from_x and from_y say outright ' +
          'which place is seen here.',
      ),
      choice('edges', 'Past the edges', ['Empty', 'Repeat', 'Mirror'], 2),
      choice(
        'gives',
        'Gives',
        ['The image', 'How far each place is moved'],
        0,
        'The second one is for a Shader that looks there itself: red is across, and green is down.',
      ),
    ],
  },
  {
    kind: 'distance',
    label: 'Distance',
    group: 'Images',
    about: 'How far each place is from what is bright: for glows, outlines and rings around any shape.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('show', 'Shows', ['Bright near it', 'Bright far away', 'Rings', 'The nearest color']),
      choice('way', 'Measures', ['Outward', 'Inward']),
      num('level', 'Bright from', 0.5, 0.001, 1, 0.001),
      num('reach', 'Reach', 0.3, 0.001, 2, 0.001, '1 is as far as the image is high.'),
      num('rings', 'Rings', 6, 1, 60),
      num('move', 'Rings move', 0, -100, 100, 0.01),
      num('curve', 'Curve', 1, 0.1, 8),
    ],
  },
  {
    kind: 'feedback',
    label: 'Feedback',
    group: 'Images',
    about: 'The image from the frame before. Wire a later node back into it to make a loop.',
    inputs: [
      { name: 'Image', type: 'image' },
      { name: 'Clear', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Before', type: 'image' }],
    settings: [
      num('keep', 'Keep', 0.95, 0, 1, 0.001),
      num('zoom', 'Zoom', 1.01, 0.8, 1.25, 0.001),
      num('turn', 'Turn', 0, -20, 20, 0.05),
      num('x', 'Across', 0, -0.1, 0.1, 0.001),
      num('y', 'Up', 0, -0.1, 0.1, 0.001),
      toggle('exact', 'Keeps faint traces', false, 'Else they are cleared, so that dark places get black.'),
      toggle(
        'stops',
        'Stops at white',
        false,
        'Nothing gets brighter than white, so that a loop that adds light doesn’t stay white for long.',
      ),
    ],
  },
  {
    kind: 'recolor',
    label: 'Recolor',
    group: 'Images',
    about: 'Gives an image four new colors, from dark to bright.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      color('one', 'Dark', '#07061a'),
      color('two', 'Then', '#5b1a8a'),
      color('three', 'Then', '#ff4f6d'),
      color('four', 'Bright', '#ffe9a8'),
      num('offset', 'Offset', 0, -4, 4),
      num('repeat', 'Repeat', 1, 0.1, 10),
      num('amount', 'Amount', 1, 0, 1),
    ],
  },
  {
    kind: 'tiles',
    label: 'Tiles',
    group: 'Images',
    about: 'An image many times, in rows.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('columns', 'Columns', 4, 1, 40),
      num('rows', 'Rows', 4, 1, 40),
      toggle('mirror', 'Mirror every other one', true),
      num('shift', 'Shift the rows', 0, 0, 1),
      num('gap', 'Gap', 0, 0, 0.9),
      num('turn', 'Turn each', 0, -360, 360, 1),
    ],
  },
  {
    kind: 'crop',
    label: 'Crop',
    group: 'Images',
    about: 'Cuts the sides off an image.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('left', 'Left', 0.1, 0, 1),
      num('right', 'Right', 0.1, 0, 1),
      num('top', 'Top', 0.1, 0, 1),
      num('bottom', 'Bottom', 0.1, 0, 1),
      num('round', 'Round corners', 0, 0, 0.5),
      num('soft', 'Softness', 0, 0, 0.5),
    ],
  },
  {
    kind: 'layers',
    label: 'Layers',
    group: 'Images',
    about: 'Up to four images over each other.',
    inputs: [
      { name: 'Lowest', type: 'image' },
      { name: 'Second', type: 'image', optional: true },
      { name: 'Third', type: 'image', optional: true },
      { name: 'Highest', type: 'image', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('mode', 'Mode', ['Over', 'Add', 'Screen', 'Multiply', 'Difference', 'Lighter', 'Darker', 'Cut out by']),
      num('first', 'Lowest', 1, 0, 1),
      num('second', 'Second', 1, 0, 1),
      num('third', 'Third', 1, 0, 1),
      num('fourth', 'Highest', 1, 0, 1),
    ],
  },
  {
    kind: 'scenes',
    label: 'Scenes',
    group: 'Images',
    about: 'Up to eight looks, and a way from one to the other. Only what is seen runs.',
    inputs: [
      ...Array.from({ length: 8 }, (_, i): Port => ({ name: `Scene ${i + 1}`, type: 'image', optional: i > 0 })),
      { name: 'Next', type: 'event', optional: true },
      { name: 'Choose', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      whole('scene', 'Scene', 1, 1, 8, 'Where it starts. Keys on it change the scene over time.'),
      choice('how', 'Change by', ['Fade', 'Through black', 'Wipe', 'Slide', 'Dissolve', 'Zoom']),
      num('seconds', 'Seconds', 1, 0, 20),
      num('angle', 'Direction', 0, 0, 360, 1),
      choice('order', 'Next is', ['The one after', 'Any other']),
      toggle('keys', 'Number keys choose', true),
      whole('note', 'First MIDI note', 0, 0, 120, 'The pads from this note on choose the scenes. 0 is off.'),
    ],
  },
  {
    kind: 'frames',
    label: 'Frame memory',
    group: 'Images',
    about: 'Keeps the last seconds of an image, and shows any moment of them.',
    inputs: [
      { name: 'Image', type: 'image' },
      { name: 'By', type: 'image', optional: true },
      { name: 'Hold', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice(
        'how',
        'Show',
        ['One moment', 'Echoes', 'Slit scan', 'By an image'],
        1,
        'By an image takes each place from further back where the other image is brighter.',
      ),
      num('back', 'Seconds back', 1, 0, 10),
      whole('echoes', 'Echoes', 5, 1, 16),
      num('fade', 'Fade', 0.75, 0, 1, 0.01, 'How much of each echo is left in the next.'),
      choice('mix', 'Echoes lie', ['Lightest on top', 'Darkest on top', 'Averaged']),
      num('angle', 'Direction', 270, 0, 360, 1),
      num('seconds', 'Keeps, in seconds', 2, 0.1, 10, 0.1),
      choice('rate', 'Frames a second', ['10', '15', '30', '60'], 2),
      choice(
        'size',
        'Size of what it keeps',
        ['Whole', 'Half', 'A quarter'],
        1,
        'A smaller size takes less of the graphics card’s memory.',
      ),
    ],
  },
  {
    kind: 'movement',
    label: 'Movement',
    group: 'Images',
    about: 'Finds what moves in an image, how much, and where.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [
      { name: 'Image', type: 'image' },
      { name: 'Signal', type: 'signal' },
    ],
    settings: [
      num('least', 'Smallest change', 0.08, 0, 1),
      num(
        'seconds',
        'Compares with the last seconds',
        0.15,
        0.02,
        10,
        0.01,
        'With more seconds, it finds what wasn’t there before.',
      ),
      num('smooth', 'Smooth, in seconds', 0.1, 0, 2),
      choice('show', 'The image shows', ['What moves', 'White where it moves']),
    ],
  },
  {
    kind: 'hands',
    label: 'Hands',
    group: 'Images',
    about: 'Finds hands in an image: where they are, how open, and if they pinch. It stays on your computer.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [
      { name: 'Signal', type: 'signal' },
      { name: 'Joints', type: 'points' },
    ],
    settings: [
      choice('count', 'Hands', ['1', '2'], 1),
      num('smooth', 'Smooth, in seconds', 0.04, 0, 1),
      num('width', 'Width', 3, 0, 20, 0.01, 'How wide the whole image is, for the joints.'),
      num('size', 'Point size', 3, 0, 20),
    ],
  },
  {
    kind: 'body',
    label: 'Body',
    group: 'Images',
    about: 'Finds a person in an image, with all joints. It stays on your computer.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [
      { name: 'Signal', type: 'signal' },
      { name: 'Joints', type: 'points' },
    ],
    settings: [
      num('smooth', 'Smooth, in seconds', 0.04, 0, 1),
      toggle(
        'mirror',
        'It is a mirror',
        true,
        'Off for a video that shows people as others see them. It says which hand is the left one.',
      ),
      num('width', 'Width', 3, 0, 20, 0.01, 'How wide the whole image is, for the joints.'),
      num('size', 'Point size', 3, 0, 20),
    ],
  },
  {
    kind: 'people',
    label: 'Cut out people',
    group: 'Images',
    about: 'Keeps the people in an image, or what is behind them. It stays on your computer.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('keep', 'Keep', ['The people', 'What is behind them', 'White where they are']),
      num('soft', 'Soft edge', 0.15, 0, 0.5),
    ],
  },
  {
    kind: 'rays',
    label: 'Rays',
    group: 'Images',
    about: 'Light that streams out of the bright parts.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('length', 'Length', 0.6, 0, 1),
      num('strength', 'Strength', 0.8, 0, 5),
      num('cut', 'Only brighter than', 0.3, 0, 1),
      num('x', 'Across', 0, -2, 2),
      num('y', 'Up', 0, -2, 2),
      toggle('keep', 'Keep the image', true),
    ],
  },
  {
    kind: 'grow',
    label: 'Grow',
    group: 'Images',
    about: 'Two liquids that react, and grow into corals, mazes and spots.',
    inputs: [
      { name: 'Feed', type: 'image', optional: true },
      { name: 'Restart', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('kind', 'Pattern', ['Coral', 'Maze', 'Spots', 'Bubbles']),
      whole('speed', 'Speed', 10, 0, 24),
      num('scale', 'Scale', 1, 0.4, 2),
      num('feed', 'From the image', 0.3, 0, 1, 0.01, 'How much it grows where the image is bright.'),
      color('low', 'Color', '#080b1f'),
      color('high', 'Other color', '#7ff0d0'),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    kind: 'fluid',
    label: 'Fluid',
    group: 'Images',
    about:
      'An image as ink in water. A signal that moves stirs it, and it goes around what is bright in ' +
      'Walls. Flow can carry the points of Drift.',
    inputs: [
      { name: 'Ink', type: 'image' },
      { name: 'Stir', type: 'signal', optional: true },
      { name: 'Walls', type: 'image', optional: true },
    ],
    outputs: [
      { name: 'Image', type: 'image' },
      { name: 'Flow', type: 'image' },
    ],
    settings: [
      num('ink', 'New ink', 0.15, 0, 1),
      num('stays', 'Ink stays', 0.985, 0.8, 1, 0.001),
      num('rise', 'Ink rises', 1, -5, 5),
      num('swirl', 'Swirl', 0.4, 0, 2),
      num('calm', 'Calms down', 0.4, 0, 5),
      num('stir', 'Stir', 1, 0, 5, 0.01, 'The first two channels are a place, such as from Mouse or Pad.'),
      num('reach', 'Width of the stir', 0.08, 0.01, 0.5),
    ],
  },
  {
    kind: 'scan',
    label: 'Scan',
    group: 'Images',
    about: 'A line goes over an image, and what it saw stays.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('way', 'Goes', ['Down', 'Across', 'Outward']),
      num('seconds', 'Seconds', 4, 0.1, 60),
      num('line', 'Line', 0.003, 0, 0.1, 0.001),
      color('color', 'Line color', '#ffffff'),
    ],
  },

  // ── Shapes ──
  {
    kind: 'rectangle',
    label: 'Rectangle',
    group: 'Shapes',
    about: 'A box with sharp or round corners. It stays a drawing until an image is needed.',
    inputs: [],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      num('width', 'Width', 0.6, 0, 4, 0.01, '1 is as wide as the picture is high.'),
      num('height', 'Height', 0.6, 0, 4),
      num('corners', 'Round corners', 0, 0, 1),
      ...PLACE,
    ],
  },
  {
    kind: 'ellipse',
    label: 'Ellipse',
    group: 'Shapes',
    about: 'A circle, or a flattened one.',
    inputs: [],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      num('width', 'Width', 0.6, 0, 4, 0.01, '1 is as wide as the picture is high.'),
      num('height', 'Height', 0.6, 0, 4),
      ...PLACE,
    ],
  },
  {
    kind: 'star',
    label: 'Star',
    group: 'Shapes',
    about: 'A star, or a shape with equal sides.',
    inputs: [],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      choice('shape', 'Shape', ['Star', 'Equal sides']),
      whole('points', 'Points', 5, 3, 64),
      num('size', 'Size', 0.7, 0, 4),
      num('inside', 'Inside', 0.45, 0, 1, 0.01, 'How far in the inner corners are.'),
      num('round', 'Roundness', 0, -2, 2),
      ...PLACE,
    ],
  },
  {
    kind: 'path',
    label: 'Path',
    group: 'Shapes',
    about: 'Any outline, from the path of an SVG.',
    inputs: [],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      code(
        'path',
        'Path',
        'M12 21 C5 15 2 12 2 8 A5 5 0 0 1 12 6 A5 5 0 0 1 22 8 C22 12 19 15 12 21 Z',
        'The d of an SVG path. Most drawing apps can copy one.',
      ),
      num('size', 'Size', 0.7, 0, 4, 0.01, 'Of its longer side.'),
      ...PLACE,
    ],
  },
  {
    kind: 'words',
    label: 'Text shape',
    group: 'Shapes',
    about: 'Words as outlines, to fill, trim, morph and cut with. {1} shows the first channel of the signal.',
    inputs: [{ name: 'Numbers', type: 'signal', optional: true }],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      code('text', 'Text', 'Hello'),
      choice('font', 'Font', FONTS, 1),
      file('.ttf,.otf,.woff', '', 'Used instead of the one above.', 'Your own font'),
      num('size', 'Size', 0.35, 0, 4, 0.01, 'Of its letters. 1 is the picture’s height.'),
      num('spacing', 'Space between letters', 0, -0.2, 2),
      choice('align', 'Align', ['Left', 'Center', 'Right'], 1),
      whole('decimals', 'Decimals', 0, 0, 6),
      ...PLACE,
    ],
  },
  {
    kind: 'svg',
    label: 'SVG file',
    group: 'Shapes',
    about:
      'The shapes in an SVG file, in their own colors. Text, pictures and clips in it are left out, and ' +
      'a gradient becomes one color.',
    inputs: [],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [file('.svg'), num('size', 'Size', 0.7, 0, 4, 0.01, 'Of its longer side.'), ...PLACE],
  },
  {
    kind: 'morph',
    label: 'Morph',
    group: 'Shapes',
    about: 'Turns one shape into another, with its colors. Key the amount.',
    inputs: [
      { name: 'From', type: 'shape' },
      { name: 'To', type: 'shape' },
    ],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [num('amount', 'Amount', 0.5, 0, 1)],
  },
  {
    kind: 'combine',
    label: 'Combine',
    group: 'Shapes',
    about: 'Makes one outline out of two, or cuts one out of the other.',
    inputs: [
      { name: 'Shape', type: 'shape' },
      { name: 'With', type: 'shape' },
    ],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [choice('how', 'How', ['Join them', 'Cut out', 'Only where both are', 'Only where one is'], 1)],
  },
  {
    kind: 'shapeCopies',
    label: 'Shape copies',
    group: 'Shapes',
    about: 'The same shape many times, in a line, a grid or a circle.',
    inputs: [{ name: 'Shape', type: 'shape' }],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      choice('how', 'How', ['In a line', 'In a grid', 'Around a circle'], 2),
      whole('count', 'How many', 8, 0, 200),
      whole('rows', 'Rows', 3, 0, 100),
      num('across', 'Step across', 0.2, -4, 4, 0.01, '1 is the picture’s height.'),
      num('up', 'Step up', 0, -4, 4),
      num('radius', 'Circle’s size', 0.3, -4, 4, 0.01, 'From its middle. 1 is the picture’s height.'),
      num('part', 'How far around', 1, -4, 4, 0.01, '1 is all the way.'),
      num('each', 'Turn each', 0, -360, 360, 1, 'More than the one before it.'),
      num('grow', 'Size of each', 1, 0, 2, 0.01, 'Of the one before it.'),
      num('fade', 'Opacity of the last', 1, 0, 1),
      ...PLACE,
    ],
  },
  {
    kind: 'shapeMask',
    label: 'Mask',
    group: 'Shapes',
    about: 'Shows a shape only where another one is.',
    inputs: [
      { name: 'Shape', type: 'shape' },
      { name: 'Mask', type: 'shape' },
    ],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [toggle('invert', 'The other way around', false), num('soft', 'Soft edge', 0, 0, 1)],
  },
  {
    kind: 'fill',
    label: 'Fill',
    group: 'Shapes',
    about: 'Fills a shape with a color.',
    inputs: [{ name: 'Shape', type: 'shape' }],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [color('color', 'Color', '#ff6f91'), num('opacity', 'Opacity', 1, 0, 1)],
  },
  {
    kind: 'outline',
    label: 'Outline',
    group: 'Shapes',
    about: 'Draws a line along a shape.',
    inputs: [{ name: 'Shape', type: 'shape' }],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      color('color', 'Color', '#ffffff'),
      num('width', 'Width', 0.02, 0, 1, 0.001),
      num('opacity', 'Opacity', 1, 0, 1),
      choice('ends', 'Ends', ['Flat', 'Round', 'Square'], 1),
      choice('corners', 'Corners', ['Sharp', 'Round', 'Cut'], 1),
    ],
  },
  {
    kind: 'trim',
    label: 'Trim',
    group: 'Shapes',
    about: 'Keeps a part of a shape’s line. Key the end to draw it.',
    inputs: [{ name: 'Shape', type: 'shape' }],
    outputs: [{ name: 'Shape', type: 'shape' }],
    settings: [
      num('start', 'Start', 0, 0, 1),
      num('end', 'End', 0.6, 0, 1),
      num('shift', 'Move along', 0, -10, 10, 0.01, '1 is once around.'),
      toggle('fill', 'Trim its fill too', false),
    ],
  },
  {
    kind: 'shapeLayers',
    label: 'Shape layers',
    group: 'Shapes',
    about: 'Up to four shapes over each other. They stay a drawing.',
    inputs: [
      { name: 'Lowest', type: 'shape' },
      { name: 'Second', type: 'shape', optional: true },
      { name: 'Third', type: 'shape', optional: true },
      { name: 'Highest', type: 'shape', optional: true },
    ],
    outputs: [{ name: 'Shape', type: 'shape' }],
    shown: [3, 2, 1, 0],
    settings: [
      choice('fourthBlend', 'Highest, blend', BLENDS),
      num('fourth', 'Highest, opacity', 1, 0, 1),
      choice('thirdBlend', 'Third, blend', BLENDS),
      num('third', 'Third, opacity', 1, 0, 1),
      choice('secondBlend', 'Second, blend', BLENDS),
      num('second', 'Second, opacity', 1, 0, 1),
      choice('firstBlend', 'Lowest, blend', BLENDS),
      num('first', 'Lowest, opacity', 1, 0, 1),
    ],
  },

  // ── Points and meshes ──
  {
    kind: 'grid',
    label: 'Grid',
    group: 'Points and meshes',
    about: 'Points in rows. A signal can raise them, one channel for each column.',
    inputs: [{ name: 'Heights', type: 'signal', optional: true }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('columns', 'Columns', 32, 1, 400),
      whole('rows', 'Rows', 18, 1, 400),
      whole('layers', 'Layers', 1, 1, 50),
      num('width', 'Width', 3, 0, 20),
      num('depth', 'Depth', 2, 0, 20),
      num('height', 'Height', 1, 0, 20),
      choice('stand', 'Lies', ['Flat', 'Upright']),
      num('raise', 'Raise', 1, -10, 10),
      num('past', 'Older rows', 0, 0, 1, 0.01, 'How much each row shows an earlier moment.'),
      num('size', 'Point size', 1, 0, 10),
      color('low', 'Low color', '#3b5bdb'),
      color('high', 'High color', '#ff8a5c'),
    ],
  },
  {
    kind: 'scatter',
    label: 'Scatter',
    group: 'Points and meshes',
    about: 'Points at random, in a shape or on a mesh.',
    inputs: [{ name: 'On', type: 'mesh', optional: true }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('count', 'Count', 5000, 1, 200000),
      choice('shape', 'Shape', ['Box', 'Ball', 'Disc', 'Sphere']),
      num('width', 'Width', 2, 0, 20),
      num('size', 'Point size', 1, 0, 10),
      num('vary', 'Vary the size', 0.5, 0, 1),
      whole('seed', 'Seed', 1, 0, 999),
      color('from', 'Color', '#4cc9f0'),
      color('to', 'Other color', '#b18cff'),
    ],
  },
  {
    kind: 'attractor',
    label: 'Attractor',
    group: 'Points and meshes',
    about: 'Points that chase each other along a strange path, forever.',
    inputs: [],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      choice('which', 'Path', ['Butterfly', 'Shell', 'Weave', 'Three wings', 'Knot']),
      whole('count', 'Count', 20000, 1, 100000),
      num('speed', 'Speed', 1, 0, 5),
      num('width', 'Width', 2.6, 0, 20),
      num('size', 'Point size', 0.7, 0, 10),
      color('low', 'Slow', '#3b5bdb'),
      color('high', 'Fast', '#ff8a5c'),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    kind: 'push',
    label: 'Push',
    group: 'Points and meshes',
    about: 'Moves points with forces.',
    inputs: [
      { name: 'Points', type: 'points' },
      { name: 'Burst', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      num('gravity', 'Gravity', 0, -10, 10),
      num('swirl', 'Swirl', 0.5, -10, 10),
      num('wander', 'Wander', 1, 0, 20),
      num('scale', 'Wander scale', 1.5, 0.1, 10),
      num('home', 'Pull home', 1, 0, 20),
      num('drag', 'Drag', 1.5, 0, 10),
      num('burst', 'Burst', 3, 0, 30),
    ],
  },
  {
    kind: 'trails',
    label: 'Trails',
    group: 'Points and meshes',
    about: 'Leaves points where they were.',
    inputs: [{ name: 'Points', type: 'points' }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('length', 'Length', 12, 1, 60),
      whole('every', 'Every', 2, 1, 20, 'In frames.'),
      num('shrink', 'Shrink', 0.7, 0, 1),
      num('x', 'Drifts across', 0, -50, 50, 0.01, 'How far what was left goes in a second.'),
      num('y', 'Drifts up', 0, -50, 50),
      num('z', 'Drifts nearer', 0, -50, 50),
    ],
  },
  {
    kind: 'pointsFromTable',
    label: 'Points from table',
    group: 'Points and meshes',
    about: 'A point for each row.',
    inputs: [{ name: 'Table', type: 'table' }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      column('x', 'Across', '', 'Empty uses the row number.'),
      column('y', 'Up'),
      column('z', 'Depth'),
      column('sizeBy', 'Size'),
      column('colorBy', 'Color'),
      num('width', 'Width', 3, 0, 20),
      num('height', 'Height', 1.5, 0, 20),
      num('depth', 'Depth', 2, 0, 20),
      num('size', 'Point size', 6, 0, 100),
      color('low', 'Low color', '#3b5bdb'),
      color('high', 'High color', '#ff8a5c'),
      choice('range', 'Fill the space with', ['What is in the table', 'My own range'], 0),
      num('xFrom', 'Across from', 0, -1000, 1000),
      num('xTo', 'Across to', 1, -1000, 1000),
      num('yFrom', 'Up from', 0, -1000, 1000),
      num('yTo', 'Up to', 1, -1000, 1000),
      num('zFrom', 'Depth from', 0, -1000, 1000),
      num('zTo', 'Depth to', 1, -1000, 1000),
    ],
  },
  {
    kind: 'pointsFromImage',
    label: 'Points from image',
    group: 'Points and meshes',
    about: 'A point for each part of an image, raised by its brightness.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('columns', 'Columns', 96, 4, 128),
      num('width', 'Width', 3, 0, 20),
      num('raise', 'Raise', 0.5, -5, 5),
      num('cut', 'Leave out below', 0.05, 0, 1),
      num('size', 'Point size', 1.5, 0, 10),
    ],
  },
  {
    kind: 'shapes',
    label: 'Simple mesh',
    group: 'Points and meshes',
    about: 'A box, a ball and other simple meshes.',
    inputs: [],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      choice('shape', 'Shape', ['Box', 'Ball', 'Ring', 'Cylinder', 'Cone', 'Sheet']),
      num('width', 'Width', 1, 0, 10),
      num('height', 'Height', 1, 0, 10),
      num('depth', 'Depth', 1, 0, 10),
      num('thick', 'Thickness', 0.3, 0.01, 1, 0.01, 'For a ring.'),
      whole('detail', 'Detail', 32, 3, 160),
    ],
  },
  {
    kind: 'flock',
    label: 'Flock',
    group: 'Points and meshes',
    about: 'Points that fly together, like birds.',
    inputs: [
      { name: 'Points', type: 'points' },
      { name: 'Scare', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      num('speed', 'Speed', 1, 0, 10),
      num('reach', 'Sees this far', 0.25, 0.02, 2),
      num('follow', 'Go the same way', 1, 0, 5),
      num('gather', 'Stay together', 1, 0, 5),
      num('apart', 'Keep apart', 1, 0, 5),
      num('room', 'Room', 3, 0.1, 20, 0.01, 'They turn back at its edge.'),
    ],
  },
  {
    kind: 'emit',
    label: 'Emit',
    group: 'Points and meshes',
    about: 'Points that are born, fly and fade, like sparks and smoke.',
    inputs: [
      { name: 'From', type: 'points', optional: true },
      { name: 'Burst', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      num('rate', 'New each second', 400, 0, 20000, 1),
      whole('burst', 'In a burst', 300, 0, 10000),
      num('life', 'Seconds they live', 2, 0.05, 30),
      num('width', 'Width of the start', 0.1, 0, 10),
      num('speed', 'Speed', 1.6, 0, 20),
      num('spread', 'Spread', 0.35, 0, 1, 0.01, '0 goes straight up, and 1 goes everywhere.'),
      num('turn', 'Tilt', 0, -180, 180, 1),
      num('gravity', 'Gravity', 1, -10, 10),
      num('wander', 'Wander', 0.5, 0, 20),
      num('drag', 'Drag', 0.3, 0, 10),
      num('size', 'Size', 1, 0, 20),
      color('young', 'Color at first', '#fff0b8'),
      color('old', 'Color at the end', '#ff3d5a'),
    ],
  },
  {
    kind: 'movePoints',
    label: 'Move points',
    group: 'Points and meshes',
    about: 'Moves, turns and scales points.',
    inputs: [{ name: 'Points', type: 'points' }],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      num('x', 'Across', 0, -20, 20),
      num('y', 'Up', 0, -20, 20),
      num('z', 'Nearer', 0, -20, 20),
      num('turnX', 'Turn over', 0, -720, 720, 1),
      num('turnY', 'Turn around', 0, -720, 720, 1),
      num('turnZ', 'Turn sideways', 0, -720, 720, 1),
      num('scale', 'Scale', 1, 0.001, 20),
      num('size', 'Point size', 1, 0, 10),
    ],
  },
  {
    kind: 'formulaPoints',
    label: 'Points by formula',
    group: 'Points and meshes',
    about: 'Your own math for each point: a curve, or a change to points that come in.',
    inputs: [
      { name: 'Points', type: 'points', optional: true },
      { name: 'A', type: 'signal', optional: true },
      { name: 'B', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('count', 'How many', 100, 1, 5000, 'Without points that come in.'),
      code(
        'code',
        'Formula',
        'x = i * 4 - 2\ny = sin(i * 6 + t) * 0.5',
        'Lines called x, y, z, size, r, g, b and opacity set those of a point, and dx, dy and dz the way ' +
          'it goes. i goes from 0 to 1 over all points, n is the number of the point, random is its own ' +
          'number, a and b are the signals, and t is the time. Of a sound, a is the sample that is at the ' +
          'place of the point. A line can use its own name, which is what it was at the point before.',
      ),
    ],
  },
  {
    kind: 'shaderPoints',
    label: 'Points by shader',
    group: 'Points and meshes',
    about:
      'Your own WGSL for each point. It runs on the graphics card, up to a million points, and ' +
      'remembers where they were.',
    inputs: [
      { name: 'Points', type: 'points', optional: true },
      { name: 'Numbers', type: 'signal', optional: true },
      { name: 'Spectrum', type: 'signal', optional: true },
      { name: 'Wave', type: 'signal', optional: true },
      { name: 'Image', type: 'image', optional: true },
      { name: 'Event', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      code(
        'code',
        'WGSL',
        POINT_SHADER,
        'A Point has at, size, color, speed and random. coming(i) is a point of the input, before(i) is ' +
          'any of these a frame ago, and count is how many there are. num(0), band(0.5), wave(0.5) and ' +
          'image(uv) read the other inputs, and event is above 0 when there is one. random(i, 1u), ' +
          'noise(at) and curl(at) help.',
      ),
      whole('count', 'Points', 100000, 1, 1000000, 'With points coming in, there are as many as those.'),
      num('x', 'x', 0.5, -10, 10),
      num('y', 'y', 0, -10, 10),
      num('z', 'z', 0, -10, 10),
      num('w', 'w', 0, -10, 10),
    ],
  },
  {
    kind: 'drift',
    label: 'Drift',
    group: 'Points and meshes',
    about: 'Up to a million points on the graphics card that are born, are carried along, and fade.',
    inputs: [
      { name: 'From', type: 'points', optional: true },
      { name: 'Flow', type: 'image', optional: true },
      { name: 'Burst', type: 'event', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('count', 'Points', 60000, 1, 1000000),
      num('life', 'Seconds they live', 4, 0.05, 60),
      num('width', 'Width of the start', 2, 0, 20),
      num('depth', 'Depth of the start', 1, 0, 20),
      num('out', 'Thrown out', 0.1, 0, 20),
      num(
        'flow',
        'Follows the flow',
        1,
        -10,
        10,
        0.01,
        'Of Fluid, or of any image: red goes across and green goes down, and half is still.',
      ),
      num('tall', 'The flow is this high', 3.3, 0.1, 40, 0.1),
      num('wander', 'Wander', 0.4, 0, 20),
      num('scale', 'Scale of that', 1, 0.05, 20),
      num('gravity', 'Gravity', 0, -10, 10),
      num('drag', 'Drag', 2, 0, 20),
      num('size', 'Size', 0.5, 0, 20),
      color('young', 'Color at first', '#7fe3ff'),
      color('old', 'Color at the end', '#7a3dff'),
      num('light', 'Light', 0.4, 0, 10),
    ],
  },
  {
    kind: 'joinPoints',
    label: 'Join points',
    group: 'Points and meshes',
    about: 'Points from several places together.',
    inputs: [
      { name: 'A', type: 'points' },
      { name: 'B', type: 'points', optional: true },
      { name: 'C', type: 'points', optional: true },
    ],
    outputs: [{ name: 'Points', type: 'points' }],
    settings: [],
  },
  {
    kind: 'route',
    label: 'Route',
    group: 'Points and meshes',
    about:
      'Points along a winding way that never ends. You are in the middle of it, and it turns with you, ' +
      'so it always leads away from you.',
    inputs: [
      { name: 'How far', type: 'signal', optional: true },
      { name: 'Sizes', type: 'signal', optional: true },
    ],
    outputs: [
      { name: 'Points', type: 'points' },
      { name: 'Signal', type: 'signal' },
    ],
    settings: [
      num('ahead', 'Ahead', 30, 0, 400, 0.1, 'How far it can be seen.'),
      num('behind', 'Behind', 4, 0, 50, 0.1),
      num('gap', 'Between points', 0.25, 0.05, 5),
      num('bends', 'Bends', 35, 0, 120, 1, 'How far it turns left and right, in degrees.'),
      num('hills', 'Hills', 5, 0, 60, 1, 'How far it goes up and down, in degrees.'),
      num('length', 'Length of a bend', 14, 1, 200, 0.1),
      num(
        'smooth',
        'Smooth flight',
        4,
        0,
        100,
        0.1,
        'You follow the average of this much of the way, and not each small bend.',
      ),
      num('size', 'Point size', 1, 0, 10),
      num('travel', 'Sizes travel', 12, 0.1, 200, 0.1, 'How fast a change of the sizes goes away from you.'),
      num(
        'coarse',
        'Wider apart after',
        0,
        0,
        400,
        0.1,
        'Beyond this, points are twice as far apart, then four times and eight times, so that a long way ' +
          'costs less. 0 leaves them as they are.',
      ),
      whole(
        'every',
        'Only each',
        1,
        1,
        1000,
        'For things along the way: only each tenth point, for example. They stay at their places.',
      ),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    kind: 'links',
    label: 'Links',
    group: 'Points and meshes',
    about: 'A line between points that are near.',
    inputs: [{ name: 'Points', type: 'points' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('reach', 'How near', 0.3, 0.01, 5),
      whole('most', 'Lines for each', 3, 1, 12),
      num('width', 'Width', 0.006, 0.0005, 0.5, 0.0005),
      color('color', 'Color', '#8fb7ff'),
    ],
  },
  {
    kind: 'tube',
    label: 'Tube',
    group: 'Points and meshes',
    about: 'A tube through points, one after the other.',
    inputs: [{ name: 'Points', type: 'points' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      whole('count', 'How many', 1, 1, 500, 'After Trails, as many as there were points.'),
      num('width', 'Width', 0.03, 0.001, 1, 0.001),
      whole('sides', 'Sides', 8, 3, 32),
      toggle('closed', 'Closed', false),
    ],
  },
  {
    kind: 'sweep',
    label: 'Sweep',
    group: 'Points and meshes',
    about: 'Draws a shape along points: a canyon, a road or a tunnel. The size of each point is its width there.',
    inputs: [
      { name: 'Shape', type: 'shape' },
      { name: 'Along', type: 'points' },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('size', 'Size', 2, 0.01, 50, 0.01, 'How high the whole picture that the shape was drawn on is.'),
      whole('corners', 'Corners', 64, 2, 400, 'In how many parts the outline is cut.'),
      num('uneven', 'Unevenness', 0, 0, 5),
      num('scale', 'Size of the bumps', 2, 0.05, 50),
      num('tile', 'An image is this long', 6, 0.1, 100, 0.01, 'Then it goes on in a mirror.'),
      num(
        'slide',
        'Slide',
        0,
        -100000,
        100000,
        0.01,
        'How far along its surface it starts. The first channel of a Route keeps it in place.',
      ),
      whole('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    kind: 'relief',
    label: 'Relief',
    group: 'Points and meshes',
    about: 'Raises a mesh where an image is bright, down to the smallest part of it.',
    inputs: [
      { name: 'Mesh', type: 'mesh' },
      { name: 'Image', type: 'image' },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('amount', 'Amount', 0.1, -5, 5, 0.001),
      num('level', 'Stays where it is', 0.5, 0, 1, 0.01, 'How bright the image is where the mesh doesn’t move.'),
    ],
  },
  {
    kind: 'reflect',
    label: 'Reflect',
    group: 'Points and meshes',
    about:
      'Makes a flat mesh a mirror, such as water. The image comes from a second Render with the same ' +
      'camera, set to As a mirror sees it.',
    inputs: [
      { name: 'Mesh', type: 'mesh' },
      { name: 'Mirror image', type: 'image' },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('amount', 'Amount', 1, 0, 10, 0.01, '1 is as water does it: more, the flatter you look at it.'),
      num('bend', 'Bent by waves', 0.3, 0, 3, 0.01, 'How far a Relief moves what is seen in it.'),
    ],
  },
  {
    kind: 'model',
    label: 'Model',
    group: 'Points and meshes',
    about: 'A mesh from a glTF or OBJ file.',
    inputs: [],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [file('.glb,.gltf,.obj'), num('size', 'Size', 1.5, 0.01, 20)],
  },
  {
    kind: 'extrude',
    label: 'Extrude',
    group: 'Points and meshes',
    about: 'Gives a shape or words a depth, with round edges.',
    inputs: [{ name: 'Shape', type: 'shape' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('size', 'Size', 2, 0.01, 20, 0.01, 'How high the whole picture that it was drawn on is.'),
      num('depth', 'Depth', 0.25, 0, 10),
      num('bevel', 'Round edge', 0.015, 0, 0.5, 0.001, 'Less, if thin parts of it look torn.'),
      num('raise', 'Raise each layer', 0.02, -2, 2, 0.001, 'For a drawing of many shapes.'),
      toggle('keep', 'Keeps its colors', true),
    ],
  },
  {
    kind: 'material',
    label: 'Material',
    group: 'Points and meshes',
    about: 'What a mesh is made of: matt, shiny, metal, or glowing.',
    inputs: [{ name: 'Mesh', type: 'mesh' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      color('color', 'Color', '#e8b04a'),
      toggle('own', 'Use this color', true, 'Off keeps the mesh’s own.'),
      num('rough', 'Roughness', 0.3, 0, 1, 0.01, 'At 0 it mirrors what is around.'),
      num('metal', 'Metal', 0, 0, 1),
      num('glow', 'Glow', 0, 0, 20),
      num('clear', 'See-through', 0, 0, 1, 0.01, 'Above 0, what is clear in its image is clear on the mesh too.'),
    ],
  },
  {
    kind: 'shaderMaterial',
    label: 'Material by shader',
    group: 'Points and meshes',
    about:
      'Your own WGSL for what a mesh looks like, and for its shape. It gets the light, the shadows and ' +
      'the reflections of Render.',
    inputs: [
      { name: 'Mesh', type: 'mesh' },
      { name: 'A', type: 'image', optional: true },
      { name: 'B', type: 'image', optional: true },
      { name: 'Numbers', type: 'signal', optional: true },
      { name: 'Spectrum', type: 'signal', optional: true },
      { name: 'Wave', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      code(
        'code',
        'WGSL',
        SURFACE_SHADER,
        'A Surface has color, opacity, rough, metal, glow, normal and lit, which you can change. lit goes ' +
          'from 1 to 0, where it has its color without any light. It also has at, its place on the mesh, ' +
          'place, where that is in the scene, uv, to_eye, and copy, the number of the copy. a(uv) and b(uv) ' +
          'read the images, and num(0), band(0.5) and wave(0.5) the signals. noise(at) and curl(at) help.',
      ),
      toggle(
        'clear',
        'See-through',
        false,
        'Then opacity can be anything from 0 to 1. Without this, what is below a half is cut out.',
      ),
      num('x', 'x', 0.5, -10, 10),
      num('y', 'y', 0, -10, 10),
      num('z', 'z', 0, -10, 10),
      num('w', 'w', 0, -10, 10),
    ],
  },
  {
    kind: 'light',
    label: 'Light',
    group: 'Points and meshes',
    about: 'A lamp, a spot, or light from far away. It goes along with meshes into Render, up to eight of them.',
    inputs: [{ name: 'At points', type: 'points', optional: true }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      choice('how', 'Shines', ['All around', 'Like a spot', 'From far away']),
      color('color', 'Color', '#ffd9a8'),
      num('strength', 'Strength', 2, 0, 50),
      num('reach', 'Reach', 6, 0.01, 100),
      num('x', 'Across', 1.2, -20, 20),
      num('y', 'Up', 1.2, -20, 20),
      num('z', 'Nearer', 1.2, -20, 20),
      num('cone', 'Cone', 40, 1, 170, 1, 'In degrees.'),
      num('aimX', 'Aims across', 0, -20, 20),
      num('aimY', 'Aims up', 0, -20, 20),
      num('aimZ', 'Aims nearer', 0, -20, 20),
      num('bulb', 'Bulb', 0.04, 0, 2, 0.001, 'How large the lamp itself is. 0 hides it.'),
    ],
  },
  {
    kind: 'deform',
    label: 'Deform',
    group: 'Points and meshes',
    about: 'Bends a mesh.',
    inputs: [{ name: 'Mesh', type: 'mesh' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      choice('how', 'How', ['Noise', 'Twist', 'Waves', 'Puff up']),
      num('amount', 'Amount', 0.3, -5, 5),
      num('scale', 'Scale', 1.5, 0.1, 20),
      num('speed', 'Speed', 0.5, -5, 5),
    ],
  },
  {
    kind: 'moveMesh',
    label: 'Move mesh',
    group: 'Points and meshes',
    about: 'Moves, turns and scales a mesh.',
    inputs: [{ name: 'Mesh', type: 'mesh' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('x', 'Across', 0, -20, 20),
      num('y', 'Up', 0, -20, 20),
      num('z', 'Nearer', 0, -20, 20),
      num('turnX', 'Turn over', 0, -720, 720, 1),
      num('turnY', 'Turn around', 0, -720, 720, 1),
      num('turnZ', 'Turn sideways', 0, -720, 720, 1),
      num('scale', 'Scale', 1, 0.001, 20),
    ],
  },
  {
    kind: 'wrap',
    label: 'Wrap',
    group: 'Points and meshes',
    about: 'Puts an image on a mesh.',
    inputs: [
      { name: 'Mesh', type: 'mesh' },
      { name: 'Image', type: 'image' },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [],
  },
  {
    kind: 'joinMeshes',
    label: 'Join meshes',
    group: 'Points and meshes',
    about: 'Several meshes as one.',
    inputs: [
      { name: 'A', type: 'mesh' },
      { name: 'B', type: 'mesh', optional: true },
      { name: 'C', type: 'mesh', optional: true },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [],
  },
  {
    kind: 'wireframe',
    label: 'Wireframe',
    group: 'Points and meshes',
    about: 'Only the lines of a mesh.',
    inputs: [{ name: 'Mesh', type: 'mesh' }],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [num('width', 'Width', 0.008, 0.0005, 0.5, 0.0005)],
  },
  {
    kind: 'copies',
    label: 'Copies',
    group: 'Points and meshes',
    about: 'A copy of a mesh at each point, in its size and color.',
    inputs: [
      { name: 'Mesh', type: 'mesh' },
      { name: 'Points', type: 'points' },
    ],
    outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      num('size', 'Size', 0.06, 0.001, 5, 0.001),
      toggle('stand', 'Stretch from the floor', false, 'For bars: each copy reaches up to its point.'),
      num('spin', 'Spin', 0, -5, 5, 0.01, 'Turns a second.'),
      num('vary', 'Vary the turn', 0, 0, 1),
      toggle('face', 'Turn the way they go', false, 'Points of a Route and a Flock have a way they go.'),
    ],
  },
  {
    kind: 'render',
    label: 'Render',
    group: 'Points and meshes',
    about: 'Films meshes and points with a camera.',
    inputs: [
      { name: 'Mesh', type: 'mesh', optional: true },
      { name: 'Mesh 2', type: 'mesh', optional: true },
      { name: 'Points', type: 'points', optional: true },
      { name: 'Around', type: 'image', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('around', 'Camera around', 30, -720, 720, 1),
      num('above', 'Camera above', 20, -89, 89, 1),
      num('distance', 'Camera distance', 4, 0.1, 50),
      num('lens', 'Lens', 45, 10, 120, 1, 'In degrees.'),
      num('lookUp', 'Look up', 0, -5, 5),
      num('light', 'Light around', 40, -180, 180, 1),
      num('shade', 'Light in shadows', 0.25, 0, 1),
      num('shine', 'Shine', 0.4, 0, 1),
      color('color', 'Mesh color', '#dfe6ff'),
      num('points', 'Point size', 1, 0, 20),
      toggle('glow', 'Points add light', true),
      color('back', 'Background', '#05070d'),
      num('opacity', 'Background opacity', 1, 0, 1),
      num('power', 'Light', 1, 0, 10, 0.01, 'The one that every Render has. Light nodes come on top.'),
      num('shadows', 'Shadows', 0, 0, 1, 0.01, 'Of that light.'),
      num('mirrors', 'Reflections', 1, 0, 5, 0.01, 'How bright what is around is, for a Material.'),
      toggle('behind', 'Around is seen behind', false),
      num('lookAcross', 'Look across', 0, -20, 20),
      num('roll', 'Camera tilt', 0, -180, 180, 0.1, 'Sideways, in degrees.'),
      num('shadowReach', 'Shadows reach', 0, 0, 200, 0.1, 'How far there are shadows. 0 finds out by itself.'),
      num('fog', 'Fog', 0, 0, 2, 0.001, 'How much of what is behind comes in front of each step into the distance.'),
      num('fogFrom', 'Fog starts at', 2, 0, 200, 0.1),
      toggle(
        'mirrored',
        'As a mirror sees it',
        false,
        'For Reflect: the scene upside down, without what is below the mirror.',
      ),
      num('mirrorAt', 'The mirror is this high', 0, -20, 20),
      num(
        'sharp',
        'Sharpness',
        1,
        0.1,
        1,
        0.01,
        'At 0.5, the picture is half as wide and high, which is four times less work.',
      ),
      num(
        'streaks',
        'Points are streaks',
        0,
        0,
        2,
        0.001,
        'How many seconds of its way a point shows, if points add light.',
      ),
    ],
  },

  // ── Tables ──
  {
    kind: 'filter',
    label: 'Filter',
    group: 'Tables',
    about: 'Keeps the rows that pass a test.',
    inputs: [{ name: 'Table', type: 'table' }],
    outputs: [{ name: 'Table', type: 'table' }],
    settings: [
      column('column', 'Column'),
      choice('test', 'Keep if it', ['Is', 'Isn’t', 'Contains', 'Is more than', 'Is less than']),
      text('value', 'Value'),
    ],
  },
  {
    kind: 'sort',
    label: 'Sort',
    group: 'Tables',
    about: 'Puts rows in order.',
    inputs: [{ name: 'Table', type: 'table' }],
    outputs: [{ name: 'Table', type: 'table' }],
    settings: [
      column('column', 'Column'),
      toggle('down', 'Largest first', true),
      whole('limit', 'Keep only', 0, 0, 10000, '0 keeps them all.'),
    ],
  },
  {
    kind: 'join',
    label: 'Join',
    group: 'Tables',
    about: 'Adds the columns of a second table, where a column is the same.',
    inputs: [
      { name: 'Table', type: 'table' },
      { name: 'Other', type: 'table' },
    ],
    outputs: [{ name: 'Table', type: 'table' }],
    settings: [column('column', 'Column that both have')],
  },
  {
    kind: 'tally',
    label: 'Tally',
    group: 'Tables',
    about: 'One row for each different value of a column, with a count or a sum.',
    inputs: [{ name: 'Table', type: 'table' }],
    outputs: [{ name: 'Table', type: 'table' }],
    settings: [
      column('by', 'For each'),
      choice('how', 'How', ['Count', 'Sum', 'Average', 'Highest', 'Lowest']),
      column('column', 'Of column'),
    ],
  },

  {
    kind: 'chart',
    label: 'Chart',
    group: 'Tables',
    about: 'A table or a signal as a chart, with nothing behind it.',
    inputs: [
      { name: 'Table', type: 'table', optional: true },
      { name: 'Signal', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('type', 'Type', [...CHARTS]),
      column('x', 'Names or across'),
      column('y', 'Numbers'),
      column('series', 'A color for each'),
      toggle('sideways', 'Sideways', false),
      num('seconds', 'Seconds', 6, 0.5, 60, 0.5, 'How much of the past a signal shows.'),
      choice('range', 'Range', ['From the numbers', 'My own']),
      num('low', 'Low', 0, -1000, 1000),
      num('high', 'High', 1, -1000, 1000),
      choice('colors', 'Colors', ['Many', 'From one to the other']),
      color('one', 'Color', '#4da3ff'),
      color('two', 'Other color', '#ff5f8f'),
      color('ink', 'Text color', '#dfe6f5'),
      num('text', 'Text size', 0.036, 0.01, 0.15, 0.001, 'Lines and dots grow with it.'),
      toggle('words', 'Names, numbers and grid', true),
      num('share', 'Shown', 1, 0, 1, 0.01, 'From left to right. Keys on it draw the chart over time.'),
      num('turn', 'Turn', -35, -360, 360, 1),
      num('tilt', 'Tilt', 30, 0, 90, 1),
    ],
  },

  // ── Repeat ──
  {
    kind: 'repeat',
    label: 'Repeat',
    group: 'Repeat',
    about: 'Runs the nodes inside it many times, and puts the results together.',
    // Its ports are those of the nodes inside.
    inputs: [],
    outputs: [],
    settings: [
      { ...whole('count', 'Times', 6, 1, 100), isFixed: true } as Setting,
      {
        ...num('later', 'Later, each', 0, -5, 5, 0.01, 'How many seconds each copy is behind the one before.'),
        isFixed: true,
      } as Setting,
      choice(
        'blend',
        'Blend',
        ['Over', 'Add', 'Screen', 'Multiply', 'Difference', 'Lighter', 'Darker'],
        0,
        'How the copies lie on each other. The last one is on top.',
      ),
      choice('signals', 'Signals', ['Side by side', 'Added', 'Average'], 0, 'Sounds are always added.'),
    ],
  },
  {
    kind: 'whichCopy',
    label: 'Which copy',
    group: 'Repeat',
    about:
      'Inside a Repeat, this is another number for each copy. Drive settings with it to make them ' +
      'differ. The pictures in there are of the first copy.',
    inputs: [],
    outputs: [{ name: 'Copy', type: 'signal' }],
    settings: [whole('seed', 'Seed', 1, 0, 999, 'For the random channel.')],
  },

  // ── Code ──
  {
    kind: 'formula',
    label: 'Formula',
    group: 'Code',
    about: 'Your own math, with a channel for each line.',
    inputs: [
      { name: 'A', type: 'signal', optional: true },
      { name: 'B', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      code(
        'code',
        'Formula',
        'x = sin(t * 2) * 0.5\ny = cos(t * 2) * 0.5',
        'a and b are the inputs, and a2 is the second channel of a. t is the time, and dt how long a ' +
          'frame takes. A line can use its own name, which is what it was a frame ago: far = far + a * dt.',
      ),
    ],
  },
  {
    kind: 'shader',
    label: 'Shader',
    group: 'Code',
    about: 'Your own image, in WGSL.',
    inputs: [
      ...['A', 'B', 'C', 'D'].map((name): Port => ({ name, type: 'image', optional: true })),
      { name: 'Numbers', type: 'signal', optional: true },
      { name: 'Spectrum', type: 'signal', optional: true },
      { name: 'Wave', type: 'signal', optional: true },
    ],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      code(
        'code',
        'WGSL',
        SHADER,
        'a(uv) to d(uv) read the images. num(0) is the first channel of Numbers. band(0) to band(1) goes ' +
          'from the lowest to the highest channel of Spectrum, and wave(0) to wave(1) along the samples of ' +
          'Wave. sides(0.5) has left and right.',
      ),
      num('x', 'x', 0.5, -10, 10),
      num('y', 'y', 0, -10, 10),
      num('z', 'z', 0, -10, 10),
      num('w', 'w', 0, -10, 10),
    ],
  },

  // ── Output ──
  {
    kind: 'screen',
    label: 'Screen',
    group: 'Output',
    about: 'What Show puts on the whole screen.',
    inputs: [{ name: 'Image', type: 'image' }],
    outputs: [],
    settings: [
      toggle(
        'hdr',
        'HDR',
        true,
        'What is brighter than white shines, on a screen that shows HDR. All else stays as it is.',
      ),
      num('bright', 'Brightest', 4, 1, 20, 0.1, 'How many times as bright as white it can get.'),
    ],
  },
  {
    kind: 'speaker',
    label: 'Speaker',
    group: 'Output',
    about: 'Plays a sound.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [],
    settings: [num('volume', 'Volume', 0.8, 0, 1)],
  },
  {
    kind: 'record',
    label: 'Record',
    group: 'Output',
    about: 'Makes an MP4 of the whole timeline, from its start.',
    inputs: [
      { name: 'Image', type: 'image' },
      { name: 'Sound', type: 'signal', optional: true },
    ],
    outputs: [],
    settings: [
      choice('fps', 'Frames a second', ['24', '30', '60'], 2),
      num('quality', 'Megabits a second', 12, 1, 80, 1),
      toggle('hdr', 'HDR', false, 'For players and screens that show HDR. It takes longer to make.'),
      num('bright', 'Brightest', 4, 1, 20, 0.1, 'How many times as bright as white it can get.'),
    ],
  },

  // ── Notes ──
  {
    kind: 'note',
    label: 'Note',
    group: 'Notes',
    about: 'Words for whoever reads the graph.',
    inputs: [],
    outputs: [],
    settings: [code('text', 'Text', 'What this part does')],
  },
];

export const KINDS = new Map(CATALOG.map((it) => [it.kind, it]));

export const isWords = (it: Setting): it is Extract<Setting, { value: string }> => typeof it.value === 'string';
/** Where a setting's numbers start in the engine's list, or its words in the list of those. */
export function slotOf(kind: NodeKind, key: string): number {
  const wanted = kind.settings.find((it) => it.key === key);
  if (!wanted) return -1;
  let at = 0;
  for (const it of kind.settings) {
    if (it === wanted) return at;
    if (isWords(it) === isWords(wanted)) at += it.kind === 'color' ? 3 : 1;
  }
  return -1;
}
