import { whole, choice, type Kinds, type Setting, num } from '../kinds.ts';

export const REPEAT: Kinds = [
  {
    kind: 'repeat',
    label: 'Repeat',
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
    about:
      'Inside a Repeat, this is another number for each copy. Drive settings with it to make them ' +
      'differ. The pictures in there are of the first copy.',
    inputs: [],
    outputs: [{ name: 'Copy', type: 'signal' }],
    settings: [whole('seed', 'Seed', 1, 0, 999, 'For the random channel.')],
  },
];
