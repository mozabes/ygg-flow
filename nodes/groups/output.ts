import { num, choice, toggle, type Kinds } from '../kinds.ts';

export const OUTPUT: Kinds = [
  {
    kind: 'screen',
    label: 'Screen',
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
    about: 'Plays a sound.',
    inputs: [{ name: 'Sound', type: 'signal' }],
    outputs: [],
    settings: [num('volume', 'Volume', 0.8, 0, 1)],
  },
  {
    kind: 'record',
    label: 'Record',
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
];
