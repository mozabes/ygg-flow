/**
 * Every node: what goes in, what comes out, and its settings. The editor draws nodes from this, and
 * `scripts/generate.ts` makes the engine's half of it, so the two can't disagree.
 */
export type Wire = 'signal' | 'event' | 'image' | 'points' | 'mesh' | 'table';
export type Port = { name: string; type: Wire | 'any'; optional?: boolean };

export type Setting =
  | { key: string; label: string; kind: 'number'; value: number; min: number; max: number; step: number; help?: string }
  | { key: string; label: string; kind: 'choice'; value: number; options: string[]; help?: string }
  | { key: string; label: string; kind: 'toggle'; value: number; help?: string }
  | { key: string; label: string; kind: 'color'; value: [number, number, number]; help?: string }
  | { key: string; label: string; kind: 'text' | 'code' | 'column'; value: string; help?: string }
  | { key: string; label: string; kind: 'file'; value: string; accept: string; help?: string };

export const GROUPS = ['Sources', 'Signals', 'Images', 'Points and meshes', 'Tables', 'Code', 'Output'] as const;
export type Group = (typeof GROUPS)[number];

export interface NodeKind {
  kind: string;
  label: string;
  group: Group;
  about: string;
  inputs: Port[];
  outputs: Port[];
  settings: Setting[];
}

const num = (key: string, label: string, value: number, min: number, max: number, step = 0.01, help?: string): Setting =>
  ({ key, label, kind: 'number', value, min, max, step, help });
const whole = (key: string, label: string, value: number, min: number, max: number, help?: string): Setting => num(key, label, value, min, max, 1, help);
const choice = (key: string, label: string, options: string[], value = 0, help?: string): Setting => ({ key, label, kind: 'choice', value, options, help });
const toggle = (key: string, label: string, value: boolean, help?: string): Setting => ({ key, label, kind: 'toggle', value: value ? 1 : 0, help });
const color = (key: string, label: string, hex: string): Setting => ({ key, label, kind: 'color', value: rgb(hex) });
const text = (key: string, label: string, value = '', help?: string): Setting => ({ key, label, kind: 'text', value, help });
const code = (key: string, label: string, value: string, help?: string): Setting => ({ key, label, kind: 'code', value, help });
const column = (key: string, label: string, value = '', help?: string): Setting => ({ key, label, kind: 'column', value, help });
const file = (accept: string, value = '', help?: string): Setting => ({ key: 'file', label: 'File', kind: 'file', value, accept, help });

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hex = (c: readonly number[]) =>
  '#' + c.slice(0, 3).map((it) => Math.round(Math.min(1, Math.max(0, it)) * 255).toString(16).padStart(2, '0')).join('');

const FIT = ['Fit inside', 'Fill', 'Stretch'];

export const SHADER = `// Called for each pixel. uv goes from 0 to 1, with 0, 0 at the top left.
// a(uv) and b(uv) read the images. time is in seconds, and x, y, z, w are the settings.
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0);
  let d = length(p);
  let rings = 0.5 + 0.5 * sin(d * 40.0 * (0.2 + x) - time * 3.0);
  return vec4f(mix(vec3f(0.05, 0.1, 0.3), vec3f(1.0, 0.5, 0.3), rings) * (1.0 - d), 1.0);
}`;

export const CATALOG: NodeKind[] = [
  // ── Sources ──
  {
    kind: 'time', label: 'Time', group: 'Sources', about: 'Where the timeline is, and its beats.',
    inputs: [], outputs: [{ name: 'Time', type: 'signal' }, { name: 'Beat', type: 'event' }],
    settings: [num('tempo', 'Beats a minute', 120, 20, 240, 0.1)],
  },
  {
    kind: 'mouse', label: 'Mouse', group: 'Sources', about: 'The pointer over the output, from -1 to 1.',
    inputs: [], outputs: [{ name: 'Place', type: 'signal' }, { name: 'Press', type: 'event' }], settings: [],
  },
  {
    kind: 'keyboard', label: 'Keyboard', group: 'Sources', about: 'Keys as signals: 1 while a key is held.',
    inputs: [], outputs: [{ name: 'Held', type: 'signal' }, { name: 'Press', type: 'event' }],
    settings: [text('keys', 'Keys', 'a s d f', 'With spaces between them. One channel each.')],
  },
  {
    kind: 'microphone', label: 'Microphone', group: 'Sources', about: 'Sound as it comes in.',
    inputs: [], outputs: [{ name: 'Sound', type: 'signal' }], settings: [num('gain', 'Gain', 1, 0, 8)],
  },
  {
    kind: 'audio', label: 'Audio file', group: 'Sources', about: 'Sound from a file, in step with the timeline.',
    inputs: [], outputs: [{ name: 'Sound', type: 'signal' }],
    settings: [file('audio/*,video/*'), num('gain', 'Gain', 1, 0, 4), toggle('loop', 'Loop', true)],
  },
  {
    kind: 'camera', label: 'Camera', group: 'Sources', about: 'Live video from a webcam.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }],
    settings: [choice('fit', 'Fit', FIT, 1), toggle('mirror', 'Mirror', true)],
  },
  {
    kind: 'picture', label: 'Image', group: 'Sources', about: 'A picture from a file.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }], settings: [file('image/*'), choice('fit', 'Fit', FIT)],
  },
  {
    kind: 'video', label: 'Video', group: 'Sources', about: 'A video, in step with the timeline.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }],
    settings: [file('video/*'), choice('fit', 'Fit', FIT), num('speed', 'Speed', 1, 0, 4), toggle('loop', 'Loop', true)],
  },
  {
    kind: 'midi', label: 'MIDI', group: 'Sources', about: 'Notes and knobs from a MIDI device.',
    inputs: [], outputs: [{ name: 'Note', type: 'signal' }, { name: 'Press', type: 'event' }],
    settings: [whole('channel', 'Channel', 0, 0, 16, '0 listens to all of them.'), whole('knob', 'Knob number', 1, 0, 127)],
  },
  {
    kind: 'table', label: 'Table', group: 'Sources', about: 'Rows from a CSV or JSON file, a web address or typed in.',
    inputs: [], outputs: [{ name: 'Table', type: 'table' }],
    settings: [
      choice('from', 'From', ['Typed in', 'File', 'Web address']),
      code('rows', 'Rows', 'name,value\nMon,3\nTue,7\nWed,5\nThu,9\nFri,6', 'CSV, with names in the first row.'),
      file('.csv,.tsv,.json,text/csv,application/json'),
      text('url', 'Web address'), num('refresh', 'Load again after', 0, 0, 3600, 1, 'In seconds. 0 loads it once.'),
    ],
  },
  {
    kind: 'wave', label: 'Wave', group: 'Sources', about: 'A number that goes up and down.',
    inputs: [], outputs: [{ name: 'Wave', type: 'signal' }],
    settings: [
      choice('shape', 'Shape', ['Sine', 'Triangle', 'Saw', 'Square']), num('speed', 'Times a second', 0.25, 0, 20),
      num('low', 'Low', 0, -10, 10), num('high', 'High', 1, -10, 10), num('phase', 'Start', 0, 0, 1),
      whole('channels', 'Channels', 1, 1, 64), num('spread', 'Spread', 0.1, 0, 1, 0.01, 'How far apart the channels start.'),
    ],
  },
  {
    kind: 'noise', label: 'Noise', group: 'Sources', about: 'Smooth randomness, as a signal and as an image.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }, { name: 'Signal', type: 'signal' }],
    settings: [
      num('scale', 'Scale', 3, 0.1, 30), num('speed', 'Speed', 0.3, 0, 5), whole('detail', 'Detail', 3, 1, 7),
      num('contrast', 'Contrast', 1, 0, 4), num('low', 'Low', 0, -10, 10), num('high', 'High', 1, -10, 10),
      whole('channels', 'Channels', 1, 1, 64), whole('seed', 'Seed', 1, 0, 999), toggle('color', 'Color', false),
    ],
  },
  {
    kind: 'animation', label: 'Animation', group: 'Sources', about: 'A ygga file. A signal can drive one of its layers, and an image can replace a picture in it.',
    inputs: [{ name: 'Value', type: 'signal', optional: true }, { name: 'Picture', type: 'image', optional: true }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      file('.yggab,.yggabz'), num('speed', 'Speed', 1, 0, 4), toggle('loop', 'Loop', true), choice('fit', 'Fit', FIT.slice(0, 2)),
      text('layer', 'Layer to drive'), text('property', 'Property', 'transform.scale', 'Such as transform.rotation or transform.opacity.'),
    ],
  },
  {
    kind: 'text', label: 'Text', group: 'Sources', about: 'Words as an image. {1} shows the first channel of the signal.',
    inputs: [{ name: 'Numbers', type: 'signal', optional: true }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      code('text', 'Text', 'Hello'), num('size', 'Size', 0.25, 0.01, 1), whole('weight', 'Weight', 700, 100, 900), text('font', 'Font', 'sans-serif'),
      color('color', 'Color', '#ffffff'), num('x', 'Across', 0, -1, 1), num('y', 'Up', 0, -1, 1),
      choice('align', 'Align', ['Left', 'Center', 'Right'], 1), whole('decimals', 'Decimals', 0, 0, 6),
    ],
  },
  {
    kind: 'gradient', label: 'Gradient', group: 'Sources', about: 'One color into another.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('shape', 'Shape', ['Straight', 'Round', 'Around']), color('from', 'From', '#101436'), color('middle', 'Middle', '#c2417c'), color('to', 'To', '#ffc46b'),
      num('angle', 'Angle', 90, 0, 360, 1), num('offset', 'Offset', 0, -1, 1), num('repeat', 'Repeat', 1, 0.1, 20),
    ],
  },
  {
    kind: 'flat', label: 'Flat shape', group: 'Sources', about: 'A circle, a box, a polygon or a star, with nothing around it.',
    inputs: [], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('shape', 'Shape', ['Circle', 'Box', 'Polygon', 'Star']), num('size', 'Size', 0.6, 0, 3), num('wide', 'Width', 1, 0.05, 5, 0.01, 'Against its height.'), whole('sides', 'Corners', 5, 3, 24),
      num('turn', 'Turn', 0, -360, 360, 1), num('line', 'Line', 0, 0, 0.5, 0.001, 'How thick an outline is. 0 fills the shape.'), num('soft', 'Softness', 0, 0, 1),
      num('x', 'Across', 0, -2, 2), num('y', 'Up', 0, -2, 2), color('color', 'Color', '#ffc46b'),
    ],
  },

  // ── Signals ──
  {
    kind: 'math', label: 'Math', group: 'Signals', about: 'Two signals into one.',
    inputs: [{ name: 'A', type: 'signal' }, { name: 'B', type: 'signal', optional: true }], outputs: [{ name: 'Result', type: 'signal' }],
    settings: [
      choice('does', 'Does', ['A + B', 'A − B', 'A × B', 'A ÷ B', 'Smaller', 'Larger', 'A to the power B', 'Difference'], 2),
      num('b', 'B', 1, -100, 100, 0.01, 'Used when nothing is wired to B.'), num('add', 'Then add', 0, -100, 100),
    ],
  },
  {
    kind: 'remap', label: 'Remap', group: 'Signals', about: 'Moves a signal from one range to another.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      num('fromLow', 'From low', 0, -100, 100), num('fromHigh', 'From high', 1, -100, 100), num('toLow', 'To low', 0, -100, 100), num('toHigh', 'To high', 1, -100, 100),
      num('curve', 'Curve', 1, 0.1, 8), toggle('clamp', 'Stay in range', true),
    ],
  },
  {
    kind: 'smooth', label: 'Smooth', group: 'Signals', about: 'Takes the jitter out. Rise and fall can differ.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('rise', 'Rise', 0.05, 0, 5, 0.01, 'In seconds.'), num('fall', 'Fall', 0.3, 0, 5, 0.01, 'In seconds.')],
  },
  {
    kind: 'spring', label: 'Spring', group: 'Signals', about: 'Follows a signal as if on a spring, and goes past it.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('speed', 'Speed', 2, 0.1, 10, 0.01, 'Swings a second.'), num('bounce', 'Bounce', 0.7, 0, 0.98)],
  },
  {
    kind: 'channels', label: 'Channels', group: 'Signals', about: 'Takes some channels of a signal, or makes them one.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [choice('how', 'How', ['Keep them', 'Average', 'Largest', 'Smallest', 'Sum']), whole('first', 'First', 1, 1, 256), whole('count', 'How many', 1, 1, 256)],
  },
  {
    kind: 'delay', label: 'Delay', group: 'Signals', about: 'The same signal, later.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('seconds', 'Seconds', 0.5, 0, 5)],
  },
  {
    kind: 'mix', label: 'Mix', group: 'Signals', about: 'Blends two signals, or puts their channels side by side.',
    inputs: [{ name: 'A', type: 'signal' }, { name: 'B', type: 'signal' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [choice('how', 'How', ['Blend', 'Add', 'Side by side']), num('amount', 'Amount of B', 0.5, 0, 1)],
  },
  {
    kind: 'hold', label: 'Hold', group: 'Signals', about: 'Keeps the value that a signal had at the last event.',
    inputs: [{ name: 'Signal', type: 'signal' }, { name: 'When', type: 'event' }], outputs: [{ name: 'Signal', type: 'signal' }], settings: [],
  },
  {
    kind: 'spectrum', label: 'Spectrum', group: 'Signals', about: 'How loud each pitch in a sound is, from low to high.',
    inputs: [{ name: 'Sound', type: 'signal' }], outputs: [{ name: 'Bands', type: 'signal' }],
    settings: [
      whole('bands', 'Bands', 16, 1, 64), num('low', 'From', 40, 20, 2000, 1, 'In hertz.'), num('high', 'To', 12000, 200, 20000, 1, 'In hertz.'),
      num('gain', 'Gain', 1, 0, 8), num('fall', 'Fall', 0.15, 0, 2, 0.01, 'In seconds.'),
    ],
  },
  {
    kind: 'beat', label: 'Beat', group: 'Signals', about: 'Sends an event when a signal or a sound jumps up.',
    inputs: [{ name: 'Signal', type: 'signal' }], outputs: [{ name: 'Beat', type: 'event' }],
    settings: [
      num('jump', 'Jump', 1.4, 1, 5, 0.01, 'How far above its usual level.'), num('gap', 'Shortest gap', 0.2, 0, 2, 0.01, 'In seconds.'), num('floor', 'Quietest', 0.05, 0, 1),
    ],
  },
  {
    kind: 'envelope', label: 'Envelope', group: 'Signals', about: 'A rise and fall after each event.',
    inputs: [{ name: 'Event', type: 'event' }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [num('rise', 'Rise', 0.02, 0, 5), num('stay', 'Stay', 0, 0, 5), num('fall', 'Fall', 0.5, 0, 10), num('curve', 'Curve', 2, 0.2, 8)],
  },
  {
    kind: 'count', label: 'Count', group: 'Signals', about: 'Counts events.',
    inputs: [{ name: 'Event', type: 'event' }, { name: 'Start over', type: 'event', optional: true }], outputs: [{ name: 'Count', type: 'signal' }],
    settings: [whole('until', 'Start over at', 0, 0, 1000, '0 never does.'), num('step', 'Step', 1, -10, 10)],
  },
  {
    kind: 'accumulate', label: 'Accumulate', group: 'Signals', about: 'Adds a signal up over time: a speed becomes a place.',
    inputs: [{ name: 'Speed', type: 'signal' }, { name: 'Start over', type: 'event', optional: true }], outputs: [{ name: 'Place', type: 'signal' }],
    settings: [num('times', 'Times', 1, -10, 10), num('wrap', 'Start over at', 0, 0, 1000, 0.1, '0 never does.')],
  },
  {
    kind: 'logic', label: 'Logic', group: 'Signals', about: 'Yes or no, as 1 or 0. It also sends an event when it turns to yes.',
    inputs: [{ name: 'A', type: 'signal' }, { name: 'B', type: 'signal', optional: true }], outputs: [{ name: 'Yes', type: 'signal' }, { name: 'Turned on', type: 'event' }],
    settings: [choice('test', 'Yes if', ['A is more than B', 'A is less than B', 'Both are on', 'Either is on', 'A is off']), num('b', 'B', 0.5, -100, 100, 0.01, 'Used when nothing is wired to B.')],
  },
  {
    kind: 'switch', label: 'Switch', group: 'Signals', about: 'Lets one of up to four through, of any type.',
    inputs: [{ name: '1', type: 'any' }, { name: '2', type: 'any', optional: true }, { name: '3', type: 'any', optional: true }, { name: '4', type: 'any', optional: true }],
    outputs: [{ name: 'Chosen', type: 'any' }],
    settings: [num('which', 'Which', 1, 1, 4, 0.01, 'A driven number goes around: 5 is the first again.')],
  },
  {
    kind: 'sample', label: 'Sample', group: 'Signals', about: 'Numbers from one place in an image, or from a table.',
    inputs: [{ name: 'From', type: 'any' }], outputs: [{ name: 'Numbers', type: 'signal' }],
    settings: [
      num('x', 'Across', 0, -1, 1), num('y', 'Up', 0, -1, 1), column('column', 'Column', '', 'For a table.'),
      num('row', 'Row', 0, 0, 1000, 0.01, 'For a table. 0 gives each row a channel.'),
    ],
  },

  // ── Images ──
  {
    kind: 'blur', label: 'Blur', group: 'Images', about: 'Softens an image.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }], settings: [num('size', 'Size', 0.02, 0, 0.2, 0.001), num('glow', 'Glow', 0, 0, 3, 0.01, 'Adds the blur to the image instead.')],
  },
  {
    kind: 'color', label: 'Color', group: 'Images', about: 'Brightness, contrast, hue and tint.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('brightness', 'Brightness', 1, 0, 4), num('contrast', 'Contrast', 1, 0, 4), num('saturation', 'Saturation', 1, 0, 4), num('hue', 'Hue', 0, -180, 180, 1),
      num('gamma', 'Gamma', 1, 0.1, 4), color('tint', 'Tint', '#ffffff'), num('invert', 'Invert', 0, 0, 1),
    ],
  },
  {
    kind: 'blend', label: 'Blend', group: 'Images', about: 'Puts one image on another.',
    inputs: [{ name: 'Below', type: 'image' }, { name: 'Above', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [choice('mode', 'Mode', ['Over', 'Add', 'Screen', 'Multiply', 'Difference', 'Lighter', 'Darker', 'Cut out by']), num('amount', 'Amount', 1, 0, 1)],
  },
  {
    kind: 'warp', label: 'Warp', group: 'Images', about: 'Bends an image, by a pattern or by another image.',
    inputs: [{ name: 'Image', type: 'image' }, { name: 'By', type: 'image', optional: true }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'How', ['By an image', 'Waves', 'Swirl', 'Bulge', 'Mirrors'], 1), num('amount', 'Amount', 0.1, -2, 2), num('scale', 'Scale', 4, 0.5, 40), num('speed', 'Speed', 0.5, -5, 5),
    ],
  },
  {
    kind: 'transform', label: 'Transform', group: 'Images', about: 'Moves, turns and scales an image.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('x', 'Across', 0, -2, 2), num('y', 'Up', 0, -2, 2), num('scale', 'Scale', 1, 0.01, 8), num('turn', 'Turn', 0, -360, 360, 1),
      choice('edges', 'Outside', ['Empty', 'Repeat', 'Mirror']), num('opacity', 'Opacity', 1, 0, 1),
    ],
  },
  {
    kind: 'threshold', label: 'Threshold', group: 'Images', about: 'Two colors: one for dark, one for bright.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [num('level', 'Level', 0.5, 0, 1), num('soft', 'Softness', 0.05, 0, 1), color('dark', 'Dark', '#000000'), color('bright', 'Bright', '#ffffff')],
  },
  {
    kind: 'removeColor', label: 'Remove color', group: 'Images', about: 'Makes one color see-through, such as a green screen.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [color('color', 'Color', '#00c040'), num('near', 'How near', 0.25, 0, 1), num('soft', 'Softness', 0.1, 0, 1), num('clean', 'Clean the edges', 0.8, 0, 1, 0.01, 'Takes what is left of the color out of the rest.')],
  },
  {
    kind: 'style', label: 'Style', group: 'Images', about: 'Pixels, dots, scan lines and other looks.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      choice('how', 'How', ['Pixels', 'Dots', 'Scan lines', 'Few colors', 'Split colors', 'Grain', 'Dark corners']), num('size', 'Size', 14, 1, 120, 0.1), whole('steps', 'Steps', 4, 2, 16), num('amount', 'Amount', 1, 0, 1),
    ],
  },
  {
    kind: 'edges', label: 'Edges', group: 'Images', about: 'Lines where an image changes.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [num('strength', 'Strength', 2, 0, 20), num('width', 'Width', 1, 0.5, 8), num('over', 'Keep the image', 0, 0, 1), color('color', 'Color', '#ffffff')],
  },
  {
    kind: 'feedback', label: 'Feedback', group: 'Images', about: 'The image from the frame before. Wire a later node back into it to make a loop.',
    inputs: [{ name: 'Image', type: 'image' }, { name: 'Clear', type: 'event', optional: true }], outputs: [{ name: 'Before', type: 'image' }],
    settings: [num('keep', 'Keep', 0.95, 0, 1, 0.001), num('zoom', 'Zoom', 1.01, 0.8, 1.25, 0.001), num('turn', 'Turn', 0, -20, 20, 0.05), num('x', 'Across', 0, -0.1, 0.1, 0.001), num('y', 'Up', 0, -0.1, 0.1, 0.001)],
  },

  // ── Points and meshes ──
  {
    kind: 'grid', label: 'Grid', group: 'Points and meshes', about: 'Points in rows. A signal can raise them, one channel for each column.',
    inputs: [{ name: 'Heights', type: 'signal', optional: true }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('columns', 'Columns', 32, 1, 400), whole('rows', 'Rows', 18, 1, 400), whole('layers', 'Layers', 1, 1, 50),
      num('width', 'Width', 3, 0, 20), num('depth', 'Depth', 2, 0, 20), num('height', 'Height', 1, 0, 20),
      choice('stand', 'Lies', ['Flat', 'Upright']), num('raise', 'Raise', 1, -10, 10), num('past', 'Older rows', 0, 0, 1, 0.01, 'How much each row shows an earlier moment.'),
      num('size', 'Point size', 1, 0, 10), color('low', 'Low color', '#3b5bdb'), color('high', 'High color', '#ff8a5c'),
    ],
  },
  {
    kind: 'scatter', label: 'Scatter', group: 'Points and meshes', about: 'Points at random, in a shape or on a mesh.',
    inputs: [{ name: 'On', type: 'mesh', optional: true }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      whole('count', 'Count', 5000, 1, 200000), choice('shape', 'Shape', ['Box', 'Ball', 'Disc', 'Sphere']), num('width', 'Width', 2, 0, 20),
      num('size', 'Point size', 1, 0, 10), num('vary', 'Vary the size', 0.5, 0, 1), whole('seed', 'Seed', 1, 0, 999), color('from', 'Color', '#4cc9f0'), color('to', 'Other color', '#b18cff'),
    ],
  },
  {
    kind: 'push', label: 'Push', group: 'Points and meshes', about: 'Moves points with forces.',
    inputs: [{ name: 'Points', type: 'points' }, { name: 'Burst', type: 'event', optional: true }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      num('gravity', 'Gravity', 0, -10, 10), num('swirl', 'Swirl', 0.5, -10, 10), num('wander', 'Wander', 1, 0, 20), num('scale', 'Wander scale', 1.5, 0.1, 10),
      num('home', 'Pull home', 1, 0, 20), num('drag', 'Drag', 1.5, 0, 10), num('burst', 'Burst', 3, 0, 30),
    ],
  },
  {
    kind: 'trails', label: 'Trails', group: 'Points and meshes', about: 'Leaves points where they were.',
    inputs: [{ name: 'Points', type: 'points' }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [whole('length', 'Length', 12, 1, 60), whole('every', 'Every', 2, 1, 20, 'In frames.'), num('shrink', 'Shrink', 0.7, 0, 1)],
  },
  {
    kind: 'pointsFromTable', label: 'Points from table', group: 'Points and meshes', about: 'A point for each row.',
    inputs: [{ name: 'Table', type: 'table' }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [
      column('x', 'Across', '', 'Empty uses the row number.'), column('y', 'Up'), column('z', 'Depth'), column('sizeBy', 'Size'), column('colorBy', 'Color'),
      num('width', 'Width', 3, 0, 20), num('height', 'Height', 1.5, 0, 20), num('depth', 'Depth', 2, 0, 20), num('size', 'Point size', 6, 0, 100),
      color('low', 'Low color', '#3b5bdb'), color('high', 'High color', '#ff8a5c'),
      choice('range', 'Fill the space with', ['What is in the table', 'My own range'], 0),
      num('xFrom', 'Across from', 0, -1000, 1000), num('xTo', 'Across to', 1, -1000, 1000), num('yFrom', 'Up from', 0, -1000, 1000), num('yTo', 'Up to', 1, -1000, 1000),
      num('zFrom', 'Depth from', 0, -1000, 1000), num('zTo', 'Depth to', 1, -1000, 1000),
    ],
  },
  {
    kind: 'pointsFromImage', label: 'Points from image', group: 'Points and meshes', about: 'A point for each part of an image, raised by its brightness.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [{ name: 'Points', type: 'points' }],
    settings: [whole('columns', 'Columns', 96, 4, 128), num('width', 'Width', 3, 0, 20), num('raise', 'Raise', 0.5, -5, 5), num('cut', 'Leave out below', 0.05, 0, 1), num('size', 'Point size', 1.5, 0, 10)],
  },
  {
    kind: 'shapes', label: 'Shapes', group: 'Points and meshes', about: 'A box, a ball and other simple meshes.',
    inputs: [], outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [
      choice('shape', 'Shape', ['Box', 'Ball', 'Ring', 'Cylinder', 'Cone', 'Sheet']), num('width', 'Width', 1, 0, 10), num('height', 'Height', 1, 0, 10), num('depth', 'Depth', 1, 0, 10),
      num('thick', 'Thickness', 0.3, 0.01, 1, 0.01, 'For a ring.'), whole('detail', 'Detail', 32, 3, 160),
    ],
  },
  {
    kind: 'model', label: 'Model', group: 'Points and meshes', about: 'A mesh from a glTF file.',
    inputs: [], outputs: [{ name: 'Mesh', type: 'mesh' }], settings: [file('.glb,.gltf'), num('size', 'Size', 1.5, 0.01, 20)],
  },
  {
    kind: 'deform', label: 'Deform', group: 'Points and meshes', about: 'Bends a mesh.',
    inputs: [{ name: 'Mesh', type: 'mesh' }], outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [choice('how', 'How', ['Noise', 'Twist', 'Waves', 'Puff up']), num('amount', 'Amount', 0.3, -5, 5), num('scale', 'Scale', 1.5, 0.1, 20), num('speed', 'Speed', 0.5, -5, 5)],
  },
  {
    kind: 'copies', label: 'Copies', group: 'Points and meshes', about: 'A copy of a mesh at each point, in its size and color.',
    inputs: [{ name: 'Mesh', type: 'mesh' }, { name: 'Points', type: 'points' }], outputs: [{ name: 'Mesh', type: 'mesh' }],
    settings: [num('size', 'Size', 0.06, 0.001, 5, 0.001), toggle('stand', 'Stretch from the floor', false, 'For bars: each copy reaches up to its point.'), num('spin', 'Spin', 0, -5, 5, 0.01, 'Turns a second.'), num('vary', 'Vary the turn', 0, 0, 1)],
  },
  {
    kind: 'render', label: 'Render', group: 'Points and meshes', about: 'Films meshes and points with a camera.',
    inputs: [{ name: 'Mesh', type: 'mesh', optional: true }, { name: 'Mesh 2', type: 'mesh', optional: true }, { name: 'Points', type: 'points', optional: true }],
    outputs: [{ name: 'Image', type: 'image' }],
    settings: [
      num('around', 'Camera around', 30, -720, 720, 1), num('above', 'Camera above', 20, -89, 89, 1), num('distance', 'Camera distance', 4, 0.1, 50), num('lens', 'Lens', 45, 10, 120, 1, 'In degrees.'),
      num('lookUp', 'Look up', 0, -5, 5), num('light', 'Light around', 40, -180, 180, 1), num('shade', 'Light in shadows', 0.25, 0, 1), num('shine', 'Shine', 0.4, 0, 1),
      color('color', 'Mesh color', '#dfe6ff'), num('points', 'Point size', 1, 0, 20), toggle('glow', 'Points add light', true), color('back', 'Background', '#05070d'), num('opacity', 'Background opacity', 1, 0, 1),
    ],
  },

  // ── Tables ──
  {
    kind: 'filter', label: 'Filter', group: 'Tables', about: 'Keeps the rows that pass a test.',
    inputs: [{ name: 'Table', type: 'table' }], outputs: [{ name: 'Table', type: 'table' }],
    settings: [column('column', 'Column'), choice('test', 'Keep if it', ['Is', 'Isn’t', 'Contains', 'Is more than', 'Is less than']), text('value', 'Value')],
  },
  {
    kind: 'sort', label: 'Sort', group: 'Tables', about: 'Puts rows in order.',
    inputs: [{ name: 'Table', type: 'table' }], outputs: [{ name: 'Table', type: 'table' }],
    settings: [column('column', 'Column'), toggle('down', 'Largest first', true), whole('limit', 'Keep only', 0, 0, 10000, '0 keeps them all.')],
  },
  {
    kind: 'join', label: 'Join', group: 'Tables', about: 'Adds the columns of a second table, where a column is the same.',
    inputs: [{ name: 'Table', type: 'table' }, { name: 'Other', type: 'table' }], outputs: [{ name: 'Table', type: 'table' }],
    settings: [column('column', 'Column that both have')],
  },

  // ── Code ──
  {
    kind: 'formula', label: 'Formula', group: 'Code', about: 'Your own math, with a channel for each line.',
    inputs: [{ name: 'A', type: 'signal', optional: true }, { name: 'B', type: 'signal', optional: true }], outputs: [{ name: 'Signal', type: 'signal' }],
    settings: [
      code('code', 'Formula', 'x = sin(t * 2) * 0.5\ny = cos(t * 2) * 0.5', 'a and b are the inputs, and a2 is the second channel of a. t is the time.'),
    ],
  },
  {
    kind: 'shader', label: 'Shader', group: 'Code', about: 'Your own image, in WGSL.',
    inputs: [{ name: 'A', type: 'image', optional: true }, { name: 'B', type: 'image', optional: true }], outputs: [{ name: 'Image', type: 'image' }],
    settings: [code('code', 'WGSL', SHADER), num('x', 'x', 0.5, -10, 10), num('y', 'y', 0, -10, 10), num('z', 'z', 0, -10, 10), num('w', 'w', 0, -10, 10)],
  },

  // ── Output ──
  {
    kind: 'screen', label: 'Screen', group: 'Output', about: 'What Show puts on the whole screen.',
    inputs: [{ name: 'Image', type: 'image' }], outputs: [], settings: [],
  },
  {
    kind: 'speaker', label: 'Speaker', group: 'Output', about: 'Plays a sound.',
    inputs: [{ name: 'Sound', type: 'signal' }], outputs: [], settings: [num('volume', 'Volume', 0.8, 0, 1)],
  },
  {
    kind: 'record', label: 'Record', group: 'Output', about: 'Makes an MP4 of the whole timeline, from its start.',
    inputs: [{ name: 'Image', type: 'image' }, { name: 'Sound', type: 'signal', optional: true }], outputs: [],
    settings: [choice('fps', 'Frames a second', ['24', '30', '60'], 2), num('quality', 'Megabits a second', 12, 1, 80, 1)],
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
