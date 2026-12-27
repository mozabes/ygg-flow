import { num, code, type Kinds, type Port } from '../kinds.ts';
import { SHADER } from '../startCode.ts';

export const CODE: Kinds = [
  {
    kind: 'formula',
    label: 'Formula',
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
];
