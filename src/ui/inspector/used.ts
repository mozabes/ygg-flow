/** Settings that do nothing for now aren't shown. */
import { CHARTS } from '../../../nodes/catalog.ts';
import type { FlowNode } from '../../flow/types.ts';

type Test = (it: FlowNode) => boolean;

const is =
  (key: string, ...values: number[]): Test =>
  ({ settings }) =>
    values.includes(Number(settings[key]));
const isOn =
  (key: string): Test =>
  ({ settings }) =>
    !!settings[key];
/** It is above 0, or a signal may bring it there. */
const isSome =
  (key: string): Test =>
  ({ settings, drives }) =>
    Number(settings[key]) > 0 || drives.some((it) => it.key === key);
const isWired =
  (input: number): Test =>
  ({ inputs }) =>
    !!inputs[input];
const not =
  (test: Test): Test =>
  (it) =>
    !test(it);
const both =
  (...tests: Test[]): Test =>
  (it) =>
    tests.every((test) => test(it));

/** By the kind of node, what has to be so for these settings to do something. */
const RULES: Record<string, Record<string, Test>> = {
  table: { rows: is('from', 0), file: is('from', 1), 'url refresh': is('from', 2) },
  words: { font: not(isOn('file')) },
  shapeCopies: {
    rows: is('how', 1),
    'across up': not(is('how', 2)),
    'radius part': is('how', 2),
    'each grow fade': not(is('how', 1)),
  },
  light: {
    cone: is('how', 1),
    'aimX aimY aimZ': not(is('how', 0)),
    'reach bulb': not(is('how', 2)),
    'x y z': not(isWired(0)),
  },
  material: { color: isOn('own') },
  screen: { bright: isOn('hdr') },
  record: { bright: isOn('hdr') },
  render: {
    behind: isWired(3),
    shadowReach: isSome('shadows'),
    fogFrom: isSome('fog'),
    mirrorAt: isOn('mirrored'),
    streaks: both(isWired(2), isOn('glow')),
  },
  route: { travel: isWired(1) },
  sweep: { 'scale seed': isSome('uneven') },
  scenes: { angle: is('how', 2, 3), order: isWired(8) },
  frames: { 'echoes fade mix': is('how', 1), angle: is('how', 2) },
  stamps: { edge: isOn('own'), 'zoom spin': isWired(1), 'lineColor lineOpacity': isSome('line') },
  signalLine: { line: is('how', 0, 1, 2), gap: not(is('how', 0, 1, 2)), 'long both': not(is('how', 2)) },
  distance: { 'rings move': is('show', 2) },
  drift: { 'width depth': not(isWired(0)), 'flow tall': isWired(1) },
  star: { inside: is('shape', 0) },
  shapes: { thick: is('shape', 2) },
  mix: { amount: not(is('how', 2)) },
  math: { b: not(isWired(1)) },
  logic: { b: not(isWired(1)) },
  warp: { 'scale speed': not(is('how', 0)) },
  pointsFromTable: { 'xFrom xTo yFrom yTo zFrom zTo': is('range', 1) },
  slider: { value: () => false },
  cells: { width: not(is('how', 2)), line: is('how', 0) },
  tally: { column: not(is('how', 0)) },
  flat: { sides: not(is('shape', 0, 1)) },
  style: { size: not(is('how', 3, 6)), steps: is('how', 3) },
  grid: {
    height: ({ settings }) => settings.stand === 1 || Number(settings.layers) > 1,
    'raise past': isWired(0),
  },
};

function isUsedByChart({ settings: s, inputs }: FlowNode, key: string): boolean {
  const type = CHARTS[Number(s.type)];
  const isTable = !!inputs[0];
  const is = (...list: (typeof CHARTS)[number][]) => list.includes(type);
  const hasRamp = is('Honeycomb', 'Contours', 'Horizon', 'Surface');
  switch (key) {
    case 'x':
    case 'y':
      return isTable && !is('Surface') && !(key === 'x' && is('Histogram', 'Gauge'));
    case 'series':
      return isTable && is('Bars', 'Stacked bars', 'Lines', 'Areas', 'Stream', 'Dots', 'Radar', 'Horizon');
    case 'sideways':
      return is('Bars', 'Stacked bars', 'Lollipops');
    case 'seconds':
      return !isTable;
    case 'range':
      return is(
        'Bars',
        'Stacked bars',
        'Lollipops',
        'Lines',
        'Areas',
        'Dots',
        'Histogram',
        'Violins',
        'Swarm',
        'Ridges',
        'Gauge',
        'Rings',
        'Radar',
      );
    case 'low':
      return s.range === 1 && !is('Rings', 'Radar') && isUsedByChart({ settings: s, inputs } as FlowNode, 'range');
    case 'high':
      return s.range === 1 && isUsedByChart({ settings: s, inputs } as FlowNode, 'range');
    case 'colors':
      return !hasRamp;
    case 'one':
    case 'two':
      return hasRamp || s.colors === 1;
    case 'turn':
    case 'tilt':
      return is('Surface');
    default:
      return true;
  }
}

export function isUsed(node: FlowNode, key: string): boolean {
  if (node.kind === 'chart') return isUsedByChart(node, key);
  const rule = Object.entries(RULES[node.kind] ?? {}).find(([keys]) => keys.split(' ').includes(key));
  return !rule || rule[1](node);
}
