import { CHARTS } from '../choices.ts';
import { num, whole, choice, toggle, color, text, column, type Kinds } from '../kinds.ts';

export const TABLES: Kinds = [
  {
    kind: 'filter',
    label: 'Filter',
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
      toggle('words', 'Names, numbers, and grid', true),
      num('share', 'Shown', 1, 0, 1, 0.01, 'From left to right. Keys on it draw the chart over time.'),
      num('turn', 'Turn', -35, -360, 360, 1),
      num('tilt', 'Tilt', 30, 0, 90, 1),
    ],
  },
];
