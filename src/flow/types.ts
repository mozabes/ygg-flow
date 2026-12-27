import { KINDS, isWords, slotOf, type NodeKind, type Port, type Setting, type Wire } from '../../nodes/catalog.ts';

export type SettingValue = number | string | [number, number, number];

export interface From {
  node: number;
  output: number;
}
/** A signal that adds to a setting. `part` is 0 to 2 for the red, green and blue of a color. */
export interface Drive {
  key: string;
  part: number;
  from: From;
  channel: number;
  amount: number;
}
export type Ease = 'hold' | 'straight' | 'smooth' | 'slow start' | 'slow end';
export const EASES: Ease[] = ['hold', 'straight', 'smooth', 'slow start', 'slow end'];
export interface Key {
  time: number;
  value: number;
  ease: Ease;
}

export interface FlowNode {
  id: number;
  kind: string;
  x: number;
  y: number;
  name?: string;
  settings: Record<string, SettingValue>;
  /** By the number of the input. */
  inputs: Record<number, From>;
  drives: Drive[];
  /** Keys on the timeline, by setting. Only numbers have them. */
  keys: Record<string, Key[]>;
  /** The node only runs between these times, and its own time starts at 0. */
  clip?: [number, number];
  /** Passes on what comes in, as if it weren't there. */
  isSkipped?: boolean;
  /** Its picture isn't drawn, and it only runs when something needs it. */
  hidesPreview?: boolean;
  /** The group that it is in. */
  within?: number;
  /** Which copy of a Repeat it is, from 0, and of how many. Only in the graph that `spread` makes, as is `later`. */
  copy?: [number, number];
  /** How many seconds it is behind the timeline. */
  later?: number;
  /** Only for a group or a Repeat: which inputs, outputs and settings of its nodes it shows. */
  shows?: Shows;
}

export interface Shows {
  inputs: { node: number; input: number }[];
  outputs: { node: number; output: number }[];
  settings: { node: number; key: string }[];
}

/** A file inside a project, as base64. */
export interface Asset {
  type: string;
  data: string;
}

export interface Flow {
  format: 'yggf';
  version: 1;
  name: string;
  width: number;
  height: number;
  /** The timeline's length, in seconds. */
  length: number;
  nodes: FlowNode[];
  files: Record<string, Asset>;
}

export const GROUP = 'group';
/** A group that runs many times. Where it is written out, it is the node that puts the results together. */
export const REPEAT = 'repeat';
export const isFold = (node: FlowNode) => node.kind === GROUP || node.kind === REPEAT;
const NO_KIND: NodeKind = {
  kind: GROUP,
  label: 'Group',
  group: 'Code',
  about: 'Nodes folded into one.',
  inputs: [],
  outputs: [],
  settings: [],
};
export const kindOf = (node: FlowNode): NodeKind => KINDS.get(node.kind) ?? NO_KIND;
export const nameOf = (node: FlowNode) => node.name || kindOf(node).label;

export function newNode(kind: string, id: number, x: number, y: number): FlowNode {
  const settings: FlowNode['settings'] = {};
  for (const it of KINDS.get(kind)?.settings ?? []) settings[it.key] = it.value;
  return { id, kind, x, y, settings, inputs: {}, drives: [], keys: {} };
}
export const emptyFlow = (name = 'Untitled'): Flow => ({
  format: 'yggf',
  version: 1,
  name,
  width: 1280,
  height: 720,
  length: 30,
  nodes: [],
  files: {},
});

export const settingOf = (node: FlowNode, key: string): Setting | undefined =>
  kindOf(node).settings.find((it) => it.key === key);

/** What an output carries. Switch and Sample pass on whatever comes in, so it can be unknown. */
export function outputType(nodes: Map<number, FlowNode>, from: From, depth = 0): Wire | 'any' {
  const node = nodes.get(from.node);
  if (!node || depth > 50) return 'any';
  // Several inputs may only be of one type here, so the first tells it.
  if (node.kind === REPEAT) return node.inputs[0] ? outputType(nodes, node.inputs[0], depth + 1) : 'any';
  const type = kindOf(node).outputs[from.output]?.type ?? 'any';
  if (type !== 'any') return type;
  for (const it of Object.values(node.inputs)) {
    const found = outputType(nodes, it, depth + 1);
    if (found !== 'any') return found;
  }
  return 'any';
}

export function canConnect(nodes: Map<number, FlowNode>, from: From, to: number, input: number): boolean {
  const node = nodes.get(to);
  const port = node && kindOf(node).inputs[input];
  if (!node || !port) return false;
  const type = outputType(nodes, from);
  if (type !== 'any' && port.type !== 'any' && type !== port.type && !(type === 'shape' && port.type === 'image'))
    return false;
  if (node.kind === 'sample' && type !== 'any' && type !== 'image' && type !== 'shape' && type !== 'table')
    return false;
  // Only a Feedback may close a circle.
  return (node.kind === 'feedback' && input === 0) || !dependsOn(nodes, from.node, to);
}

/** Whether a node needs another one in the same frame. */
export function dependsOn(
  nodes: Map<number, FlowNode>,
  node: number,
  other: number,
  seen = new Set<number>(),
): boolean {
  if (node === other) return true;
  if (seen.has(node)) return false;
  seen.add(node);
  const it = nodes.get(node);
  if (!it) return false;
  const sources = Object.entries(it.inputs)
    .filter(([input]) => !(it.kind === 'feedback' && input === '0'))
    .map(([, from]) => from.node);
  return [...sources, ...it.drives.map((d) => d.from.node)].some((source) => dependsOn(nodes, source, other, seen));
}

/** A port as the editor shows it: on a group, it belongs to a node inside. */
export interface ShownPort {
  port: Port;
  node: number;
  index: number;
}
export function portsOf(nodes: Map<number, FlowNode>, node: FlowNode): { inputs: ShownPort[]; outputs: ShownPort[] } {
  if (!isFold(node)) {
    const kind = kindOf(node);
    return {
      inputs: (kind.shown ?? kind.inputs.map((_, i) => i)).map((index) => ({
        port: kind.inputs[index],
        node: node.id,
        index,
      })),
      outputs: kind.outputs.map((port, index) => ({ port, node: node.id, index })),
    };
  }
  const shown = (list: { node: number; index: number }[], side: 'inputs' | 'outputs') =>
    list.flatMap(({ node: id, index }) => {
      const inner = nodes.get(id);
      const port = inner && kindOf(inner)[side][index];
      return port ? [{ port: { ...port, name: `${nameOf(inner)}: ${port.name}` }, node: id, index }] : [];
    });
  return {
    inputs: shown(
      (node.shows?.inputs ?? []).map((it) => ({ node: it.node, index: it.input })),
      'inputs',
    ),
    outputs: shown(
      (node.shows?.outputs ?? []).map((it) => ({ node: it.node, index: it.output })),
      'outputs',
    ),
  };
}

const escaped = (text: string) => text.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n');
const plain = (n: unknown) => (Number.isFinite(Number(n)) ? String(Number(n)) : '0');

/** Where a wire really comes from: past nodes that are skipped, to the first input of the same type. */
export function unskipped(nodes: Map<number, FlowNode>, from: From): From | null {
  for (let i = 0; i < 1000; i++) {
    const node = nodes.get(from.node);
    if (!node?.isSkipped) return from;
    // A loop through a Feedback would have no start without it.
    const type = outputType(nodes, from);
    const next =
      node.kind === 'feedback'
        ? undefined
        : kindOf(node)
            .inputs.map((_, input) => node.inputs[input])
            .find((it) => it && outputType(nodes, it) === type);
    if (!next) return null;
    from = next;
  }
  return null;
}

/** The graph as the engine reads it (`Graph::read`). Groups are only for people, so it hears nothing of them. */
export function forEngine(flow: Flow): string {
  const lines = [`size ${flow.width} ${flow.height}`];
  const nodes = new Map(flow.nodes.map((it) => [it.id, it]));
  for (const node of flow.nodes) {
    const kind = KINDS.get(node.kind);
    if (!kind || node.isSkipped) continue;
    lines.push(`node ${node.id} ${node.kind}`);
    const numbers: string[] = [];
    let words = 0;
    for (const it of kind.settings) {
      const value = node.settings[it.key] ?? it.value;
      if (isWords(it)) lines.push(`words ${words++} ${escaped(String(value))}`);
      else if (Array.isArray(value)) numbers.push(...value.map(plain));
      else numbers.push(plain(value));
    }
    lines.push(`set ${numbers.join(' ')}`);
    for (const [input, wire] of Object.entries(node.inputs)) {
      const from = unskipped(nodes, wire);
      if (from) lines.push(`wire ${input} ${from.node} ${from.output}`);
    }
    for (const it of node.drives) {
      const slot = slotOf(kind, it.key);
      const from = unskipped(nodes, it.from);
      if (slot >= 0 && from)
        lines.push(`drive ${slot + it.part} ${from.node} ${from.output} ${it.channel} ${plain(it.amount)}`);
    }
    for (const [key, keys] of Object.entries(node.keys)) {
      const slot = slotOf(kind, key);
      if (slot >= 0 && keys.length)
        lines.push(
          `keys ${slot} ` +
            `${keys.map((k) => `${plain(k.time)} ${plain(k.value)} ${Math.max(0, EASES.indexOf(k.ease))}`).join(' ')}`,
        );
    }
    if (node.copy) lines.push(`copy ${node.copy.join(' ')}`);
    if (node.later) lines.push(`later ${plain(node.later)}`);
    if (node.clip) lines.push(`clip ${node.clip.map(plain).join(' ')}`);
  }
  return lines.join('\n');
}

const isNumber = (it: unknown): it is number => typeof it === 'number' && Number.isFinite(it);
const isObject = (it: unknown): it is Record<string, unknown> => !!it && typeof it === 'object' && !Array.isArray(it);
const isFrom = (it: unknown): it is From => isObject(it) && Number.isInteger(it.node) && Number.isInteger(it.output);
const listOf = (it: unknown): unknown[] => (Array.isArray(it) ? it : []);
/**
 * A project may come from anyone, or be written by hand. What isn't as it should be is left out, so that the rest still
 * opens.
 */
function readNode(n: FlowNode): FlowNode {
  const { settings, inputs, drives, keys, clip, within, shows, ...rest } = n;
  const first = newNode(n.kind, n.id, 0, 0);
  const isValue = (it: unknown) =>
    typeof it === 'string' || isNumber(it) || (Array.isArray(it) && it.length === 3 && it.every(isNumber));
  const isKey = (it: unknown): it is Key => isObject(it) && isNumber(it.time) && isNumber(it.value);
  return {
    ...first,
    ...rest,
    x: isNumber(n.x) ? n.x : 0,
    y: isNumber(n.y) ? n.y : 0,
    settings: {
      ...first.settings,
      ...(Object.fromEntries(
        Object.entries(isObject(settings) ? settings : {}).flatMap(([key, it]) =>
          typeof it === 'boolean' ? [[key, Number(it)]] : isValue(it) ? [[key, it]] : [],
        ),
      ) as FlowNode['settings']),
    },
    inputs: Object.fromEntries(
      Object.entries(isObject(inputs) ? inputs : {}).filter(([, it]) => isFrom(it)),
    ) as FlowNode['inputs'],
    drives: listOf(drives).filter(
      (it): it is Drive =>
        isObject(it) &&
        isFrom(it.from) &&
        typeof it.key === 'string' &&
        isNumber(it.part) &&
        isNumber(it.channel) &&
        isNumber(it.amount),
    ),
    keys: Object.fromEntries(
      Object.entries(isObject(keys) ? keys : {}).map(([key, all]) => [key, listOf(all).filter(isKey)]),
    ),
    ...(Array.isArray(clip) && clip.length === 2 && clip.every(isNumber) && { clip }),
    ...(Number.isInteger(within) && { within }),
    ...(isObject(shows) && {
      shows: {
        inputs: listOf(shows.inputs).filter(isObject),
        outputs: listOf(shows.outputs).filter(isObject),
        settings: listOf(shows.settings).filter(isObject),
      } as unknown as Shows,
    }),
  };
}

/** Reads a project, and throws if it isn't one. Settings that are missing get their first value. */
export function readFlow(text: string): Flow {
  const it = JSON.parse(text) as Partial<Flow>;
  if (it?.format !== 'yggf' || !Array.isArray(it.nodes)) throw new Error('This isn’t a ygg-flow project.');
  if ((it.version ?? 1) > 1) throw new Error('This project is from a newer ygg-flow.');
  const number = (n: unknown, other: number, low: number, high: number) =>
    Number.isFinite(n) ? Math.min(high, Math.max(low, n as number)) : other;
  const known = new Map<number, FlowNode>();
  for (const n of it.nodes)
    if (n && Number.isInteger(n.id) && !known.has(n.id) && (n.kind === GROUP || KINDS.has(n.kind)))
      known.set(n.id, readNode(n));
  const nodes = [...known.values()];
  // A group can't be inside itself, however far around that goes.
  for (const node of nodes) {
    const seen = new Set([node.id]);
    for (let at = node.within; at !== undefined; at = known.get(at)?.within) {
      if (seen.has(at)) {
        delete node.within;
        break;
      }
      seen.add(at);
    }
  }
  return {
    format: 'yggf',
    version: 1,
    name: String(it.name ?? 'Untitled'),
    nodes,
    files: { ...it.files },
    width: Math.round(number(it.width, 1280, 16, 7680)),
    height: Math.round(number(it.height, 720, 16, 7680)),
    length: number(it.length, 30, 0.1, 86400),
  };
}
