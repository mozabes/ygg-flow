import { code, type Kinds } from '../kinds.ts';

export const NOTES: Kinds = [
  {
    kind: 'note',
    label: 'Note',
    about: 'Words for whoever reads the graph.',
    inputs: [],
    outputs: [],
    settings: [code('text', 'Text', 'What this part does')],
  },
];
