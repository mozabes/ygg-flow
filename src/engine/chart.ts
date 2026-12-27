/** The Chart node: how a table or a signal becomes a chart for ygg-charts, which draws it into a texture. */
import {
  areaDef,
  barDef,
  beeswarmDef,
  contourDef,
  donutDef,
  funnelDef,
  gaugeDef,
  hexbinDef,
  histogramDef,
  horizonDef,
  lineDef,
  lollipopDef,
  packDef,
  radarDef,
  ridgelineDef,
  ringsDef,
  roseDef,
  scatterDef,
  streamDef,
  surfaceDef,
  treemapDef,
  violinDef,
  type ChartDef,
  type DrawOptions,
} from '@mozabes/ygg-charts';
import { CHARTS, hex } from '../../nodes/catalog.ts';

export interface ChartData {
  columns: string[];
  /** A signal has none. */
  rows: string[][];
  /** What a signal was, by the seconds that it has run. */
  history: { at: number; values: number[] }[];
  last?: number;
  /** How often the words changed. */
  count: number;
}
type Type = (typeof CHARTS)[number];
interface Row {
  x: string | number;
  y: number;
  series: string;
}
interface Given {
  rows: Row[];
  /** For Surface: heights in rows and columns. */
  grid: number[][];
  range?: [number, number];
  highest: number;
  hasSeries: boolean;
  isSideways: boolean;
}

/** Cells as `Table::shown` in `tables.rt` writes them. */
export function readCells(text: string): Pick<ChartData, 'columns' | 'rows'> {
  const [columns = [], ...rows] = text.split('\x1e').map((it) => it.split('\x1f'));
  return { columns, rows };
}
/** As the engine reads them: without separators, currencies and percent signs. */
const numberOf = (cell = '') => {
  const plain = cell.replace(/[,$€£% ]/g, '');
  return plain === '' ? NaN : Number(plain);
};

const x = 'x';
const y = 'y';
const series = 'series';
const name = 'x';
const value = 'y';
const group = 'x';
const across = ({ rows, range, hasSeries }: Given) => ({
  data: rows,
  x,
  y,
  ...(hasSeries && { series }),
  ...(range && { yDomain: range }),
});
const parts = ({ rows }: Given) => ({ data: rows, name, value });
const spread = ({ rows, range }: Given) => ({ data: rows, value, group, ...(range && { domain: range }) });
const tree = ({ rows }: Given) => ({ data: rows.map((it) => ({ label: String(it.x), value: it.y })) });
/** What each type takes. `past` ones show what a signal was, and the others what it is. */
const TYPES: Record<Type, { def: ChartDef<any>; props(it: Given): object; past?: boolean }> = {
  Bars: { def: barDef, props: (it) => ({ ...across(it), horizontal: it.isSideways }) },
  'Stacked bars': { def: barDef, props: (it) => ({ ...across(it), mode: 'stacked', horizontal: it.isSideways }) },
  Lollipops: {
    def: lollipopDef,
    props: ({ rows, range, isSideways }) => ({
      data: rows,
      x,
      y,
      horizontal: isSideways,
      ...(range && { yDomain: range }),
    }),
  },
  Lines: { def: lineDef, past: true, props: across },
  Areas: { def: areaDef, past: true, props: (it) => ({ ...across(it), ...(it.hasSeries && { stack: 'stacked' }) }) },
  Stream: { def: streamDef, past: true, props: across },
  Dots: { def: scatterDef, past: true, props: across },
  Honeycomb: { def: hexbinDef, past: true, props: ({ rows }) => ({ data: rows, x, y }) },
  Contours: { def: contourDef, past: true, props: ({ rows }) => ({ data: rows, x, y }) },
  Donut: { def: donutDef, props: parts },
  Rose: { def: roseDef, props: parts },
  Rings: { def: ringsDef, props: ({ highest, ...it }) => ({ ...tree({ highest, ...it }), max: highest }) },
  Radar: {
    def: radarDef,
    props: ({ rows, highest, hasSeries }) => ({
      data: rows,
      axis: x,
      value,
      max: highest,
      ...(hasSeries && { series }),
    }),
  },
  Gauge: {
    def: gaugeDef,
    props: ({ rows, range, highest }) => ({ value: rows[0]?.y ?? null, min: range?.[0] ?? 0, max: highest }),
  },
  Bubbles: { def: packDef, props: tree },
  Blocks: { def: treemapDef, props: tree },
  Histogram: {
    def: histogramDef,
    past: true,
    props: ({ rows, range }) => ({ data: rows, value, ...(range && { domain: range }) }),
  },
  Violins: { def: violinDef, past: true, props: spread },
  Swarm: { def: beeswarmDef, past: true, props: spread },
  Ridges: { def: ridgelineDef, past: true, props: spread },
  Horizon: {
    def: horizonDef,
    past: true,
    props: ({ rows, hasSeries }) => ({ data: rows, x, y, ...(hasSeries && { series }) }),
  },
  Surface: { def: surfaceDef, past: true, props: ({ grid }) => ({ data: grid, xLabel: '', yLabel: '', zLabel: '' }) },
  Funnel: { def: funnelDef, props: parts },
};
/** Of a signal, these show the first channel across and the second up. */
const PLANES: Type[] = ['Dots', 'Honeycomb', 'Contours'];
const SPREADS: Type[] = ['Histogram', 'Violins', 'Swarm', 'Ridges'];
/** A surface has this many rows, and the others this many moments. */
const DEEP = 28;
const LONG = 240;

function fromTable(
  { columns, rows }: ChartData,
  type: Type,
  wanted: { x: string; y: string; series: string },
): Omit<Given, 'isSideways' | 'highest'> {
  const place = (it: string) => columns.findIndex((c, i) => c === it.trim() || String(i + 1) === it.trim());
  const isNumbers = columns.map((_, c) => rows.length > 0 && rows.every((row) => Number.isFinite(numberOf(row[c]))));
  const across = Math.max(0, place(wanted.x));
  let up = place(wanted.y);
  if (up < 0) up = isNumbers.findIndex((is, c) => is && c !== across);
  if (up < 0) up = isNumbers.findIndex(Boolean);
  const by = place(wanted.series);
  const hasSeries = by >= 0;
  const list = rows
    .map((row) => ({
      x: isNumbers[across] && !SPREADS.includes(type) ? numberOf(row[across]) : (row[across] ?? ''),
      y: numberOf(row[up]),
      series: hasSeries ? row[by] : '',
    }))
    .filter((it) => Number.isFinite(it.y));
  return {
    rows: list,
    hasSeries,
    grid: type === 'Surface' ? rows.map((row) => row.filter((_, c) => isNumbers[c]).map((it) => numberOf(it))) : [],
  };
}

/** Adds what the signal is now. While the timeline stands still, it takes the place of the last one. */
function remember(data: ChartData, time: number, values: number[], seconds: number, type: Type) {
  const { history } = data;
  const passed = data.last === undefined ? 0 : time < data.last ? 1 / 60 : Math.min(0.5, time - data.last);
  data.last = time;
  if (history.length && history[0].values.length !== values.length) history.length = 0;
  const at = (history.at(-1)?.at ?? 0) + passed;
  const step = seconds / (type === 'Surface' ? DEEP : LONG);
  if (history.length > 1 && at - history[history.length - 2].at < step) history.pop();
  else if (history.length === 1 && at === history[0].at) history.pop();
  history.push({ at, values });
  while (history.length > 2 && history[1].at < at - seconds) history.shift();
}

function fromSignal(
  { columns, history }: ChartData,
  type: Type,
  isPast: boolean,
  seconds: number,
): Omit<Given, 'isSideways' | 'highest'> {
  const now = history[history.length - 1];
  const several = now.values.length > 1;
  if (!isPast)
    return {
      rows: now.values.map((it, c) => ({ x: columns[c] ?? String(c + 1), y: it, series: '' })),
      hasSeries: false,
      grid: [],
    };
  const ago = (at: number) => Number((at - now.at).toFixed(3));
  if (type === 'Surface') {
    // Before it has run for long enough, the rest is flat, so that the surface keeps its size.
    const flat = Array.from({ length: Math.max(0, DEEP - history.length) }, () => now.values.map(() => 0));
    return { rows: [], hasSeries: false, grid: [...flat, ...history.map((it) => it.values)] };
  }
  if (PLANES.includes(type))
    return {
      rows: history.map(({ values: [a = 0, b = a] }) => ({ x: a, y: b, series: '' })),
      hasSeries: false,
      grid: [],
    };
  const rows = history.flatMap(({ at, values }) =>
    values.map((it, c) => {
      const label = columns[c] ?? String(c + 1);
      return SPREADS.includes(type)
        ? { x: label, y: it, series: '' }
        : { x: Math.max(-seconds, ago(at)), y: it, series: label };
    }),
  );
  return { rows, hasSeries: several && !SPREADS.includes(type), grid: [] };
}

const blended = (a: number[], b: number[], count: number) =>
  Array.from({ length: count }, (_, i) => hex(a.map((it, c) => it + ((b[c] - it) * i) / Math.max(1, count - 1))));
const several = (rows: Row[]) => new Set(rows.map((it) => it.series)).size;

/** `numbers` are the node's settings in their order, without the columns, and then what the signal is. */
export function chartOf(
  data: ChartData,
  numbers: Float32Array,
  columns: { x: string; y: string; series: string },
  time: number,
  width: number,
  height: number,
): { def: ChartDef<any>; props: any; options: DrawOptions } | null {
  const [
    which,
    sideways,
    seconds,
    range,
    low,
    high,
    colors,
    r1,
    g1,
    b1,
    r2,
    g2,
    b2,
    r3,
    g3,
    b3,
    size,
    words,
    share,
    turn,
    tilt,
    ...values
  ] = numbers;
  const type = CHARTS[Math.round(which)] ?? 'Bars';
  const { def, props, past = false } = TYPES[type];
  const isTable = data.rows.length > 0;
  if (!isTable) {
    if (!values.length) return null;
    remember(data, time, values, seconds, type);
  }
  const it = isTable ? fromTable(data, type, columns) : fromSignal(data, type, past, seconds);
  const given: Given = { ...it, isSideways: sideways > 0.5, highest: 1 };
  if (range > 0.5) given.range = [Math.min(low, high - 1e-6), high];
  else if (!isTable && type !== 'Surface' && !PLANES.includes(type)) {
    // By all that it still remembers, so that the scale doesn't jump with each beat.
    const all = data.history.flatMap((h) =>
      type === 'Areas' ? [h.values.reduce((sum, v) => sum + Math.max(0, v), 0)] : h.values,
    );
    given.range = [Math.min(0, ...all), Math.max(1e-6, ...all)];
  }
  given.highest = given.range?.[1] ?? Math.max(1e-6, ...given.rows.map((row) => row.y));
  // With two colors and no groups, each bar gets a step of its own between them.
  const isBlend = colors > 0.5;
  const one = [r1, g1, b1];
  const two = [r2, g2, b2];
  const hasOwn = isBlend && type === 'Bars' && !given.hasSeries;
  if (hasOwn) {
    given.rows = given.rows.map((row) => ({ ...row, series: String(row.x) }));
    given.hasSeries = true;
  }
  const count = given.hasSeries ? several(given.rows) : given.rows.length;
  const steps = blended(one, two, Math.min(64, Math.max(2, count)));
  const chart = hasOwn ? TYPES['Stacked bars'].props(given) : props(given);
  return {
    def,
    props: {
      label: 'Chart',
      legend: !hasOwn && count <= 8,
      ...(!isTable &&
        past &&
        !PLANES.includes(type) &&
        !SPREADS.includes(type) && { formatX: (at: unknown) => `${Number(at)} s` }),
      ...chart,
    },
    options: {
      width,
      height,
      scale: (size * height) / 11,
      text: words > 0.5,
      share,
      view: { yaw: (turn * Math.PI) / 180, pitch: (tilt * Math.PI) / 180 },
      colors: {
        ...(isBlend && { series: steps }),
        ink: hex([r3, g3, b3]),
        muted: `rgba(${[r3, g3, b3].map((c) => Math.round(c * 255)).join()},0.65)`,
        grid: `rgba(${[r3, g3, b3].map((c) => Math.round(c * 255)).join()},0.14)`,
        surface: '#0b0d16',
        ramp: [hex(one.map((c) => c * 0.25)), hex(two)],
      },
    },
  };
}
