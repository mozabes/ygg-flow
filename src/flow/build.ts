/** Builds a project in code. It throws at the first thing that doesn't fit, where the editor would leave it out. */
import { KINDS, hex, rgb, type NodeKind, type Setting, type Wire } from '../../nodes/catalog.ts';
import * as edits from './edits.ts';
import {
  REPEAT,
  canConnect,
  dependsOn,
  emptyFlow,
  kindOf,
  nameOf,
  outputType,
  portsOf,
  type Ease,
  type Flow,
  type FlowNode,
  type From,
  type SettingValue,
} from './types.ts';

/** An output: the first one of a node, or a node and which one. */
export type Ref = number | [number, number];
export const wireOf = (it: Ref): From =>
  typeof it === 'number' ? { node: it, output: 0 } : { node: it[0], output: it[1] };

/** How many letters have to change to make one word of the other. Two that are swapped are one change. */
function distance(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const row = (rows[i] = [i]);
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}
/** " Did you mean …?", or all there is when that is short. `labels` are other words for the same things. */
export function meant(word: string, all: string[], labels: string[] = []): string {
  const plain = (it: string) => it.toLowerCase().replace(/[^a-z0-9]/g, '');
  const asked = plain(word);
  const scored = all
    .map((it, i) => {
      const far = Math.min(
        ...[it, labels[i] ?? it].map((name) =>
          plain(name) === asked
            ? 0
            : asked.length > 2 && plain(name).includes(asked)
              ? 1
              : distance(asked, plain(name)),
        ),
      );
      return { it, far };
    })
    .sort((a, b) => a.far - b.far);
  const near = scored
    .filter((s) => s.far <= Math.max(1, Math.floor(asked.length / 3)))
    .slice(0, 3)
    .map((s) => s.it);
  if (near.length) return ` Did you mean ${near.join(' or ')}?`;
  return all.length && all.length <= 30 ? ` There is ${all.join(', ')}.` : '';
}

export function findKind(kind: string): NodeKind {
  const known = KINDS.get(kind);
  if (!known)
    throw new Error(
      `There is no ${kind}.${meant(
        kind,
        [...KINDS.keys()],
        [...KINDS.values()].map((it) => it.label),
      )}`,
    );
  return known;
}
export function findSetting(kind: NodeKind, key: string): Setting {
  const it = kind.settings.find((s) => s.key === key);
  if (!it)
    throw new Error(
      `${kind.kind} has no ${key}.${meant(
        key,
        kind.settings.map((s) => s.key),
        kind.settings.map((s) => s.label),
      )}`,
    );
  return it;
}
/**
 * A setting's value from how a person writes it: a color as `#rrggbb`, a choice as its words, a toggle as yes or no.
 */
export function valueOf(kind: NodeKind, it: Setting, value: SettingValue | boolean): SettingValue {
  const wrong = (wanted: string) => new Error(`${kind.kind}'s ${it.key} is ${wanted}, not ${JSON.stringify(value)}.`);
  switch (it.kind) {
    case 'color':
      if (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) return value;
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw wrong(`a color such as ${hex(it.value)}`);
      return rgb(value);
    case 'choice': {
      if (typeof value === 'number' && it.options[value] !== undefined) return value;
      const at = it.options.findIndex((o) => o.toLowerCase() === String(value).toLowerCase());
      if (at < 0)
        throw new Error(
          `${kind.kind}'s ${it.key} has no ${JSON.stringify(value)}.${meant(
            String(value),
            it.options.map((o) => JSON.stringify(o)),
          )}`,
        );
      return at;
    }
    case 'toggle':
      if (typeof value === 'boolean' || value === 0 || value === 1) return Number(value);
      throw wrong('on or off');
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) throw wrong(`a number from ${it.min} to ${it.max}`);
      return value;
    default:
      if (typeof value !== 'string') throw wrong('text');
      return value;
  }
}

const A: Record<Wire | 'any', string> = {
  signal: 'a signal',
  event: 'an event',
  image: 'an image',
  shape: 'a shape',
  points: 'points',
  mesh: 'a mesh',
  table: 'a table',
  any: 'anything',
};
/** Why a wire can't be there, or nothing if it can. */
export function misfit(
  nodes: Map<number, FlowNode>,
  from: From,
  to: number,
  input: number,
  call = (id: number) => nameOf(nodes.get(id)!),
): string {
  const node = nodes.get(to);
  const port = node && kindOf(node).inputs[input];
  if (!node || !port) return `${node ? kindOf(node).kind : to} has no input ${input}.`;
  if (canConnect(nodes, from, to, input)) return '';
  const type = outputType(nodes, from);
  if (!(node.kind === 'feedback' && input === 0) && dependsOn(nodes, from.node, to))
    return `${call(from.node)} into ${call(to)} closes a circle. Only a feedback's Image may do that.`;
  return (
    `${call(from.node)} gives ${A[type]}, and ${port.name} of ${call(to)} takes ` +
    `${node.kind === 'sample' ? 'an image or a table' : A[port.type]}.`
  );
}

/** How high a node is in the editor, for `tidy`. */
export function heightIn(flow: Flow) {
  const nodes = edits.byId(flow);
  return (node: FlowNode) => {
    const { inputs, outputs } = portsOf(nodes, node);
    return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
  };
}
export const tidied = (flow: Flow, within?: number) => edits.tidy(flow, within, heightIn(flow));
export const write = (flow: Flow) => `${JSON.stringify(flow, null, 1)}\n`;

export class Build {
  flow: Flow;
  constructor(name: string, more: Partial<Pick<Flow, 'length' | 'width' | 'height'>> = {}) {
    this.flow = { ...emptyFlow(name), ...more };
  }

  add(
    kind: string,
    settings: Record<string, SettingValue | boolean> = {},
    inputs: (Ref | null)[] = [],
    name?: string,
  ): number {
    const known = findKind(kind);
    const [flow, id] = edits.add(this.flow, kind, 0, 0);
    this.flow = name ? edits.change(flow, id, { name }) : flow;
    this.set(id, settings, known);
    inputs.forEach((it, i) => {
      if (it !== null) this.wire(it, id, i);
    });
    return id;
  }
  set(id: number, settings: Record<string, SettingValue | boolean>, kind = kindOf(edits.byId(this.flow).get(id)!)) {
    for (const [key, value] of Object.entries(settings))
      this.flow = edits.set(this.flow, id, key, valueOf(kind, findSetting(kind, key), value));
    return id;
  }
  wire(it: Ref, to: number, input: number) {
    const wrong = misfit(edits.byId(this.flow), wireOf(it), to, input);
    if (wrong) throw new Error(wrong);
    this.flow = edits.connect(this.flow, wireOf(it), to, input);
  }
  /** `channel` counts from 0, and `part` is 0 to 2 for the red, green and blue of a color. */
  drive(to: number, key: string, it: Ref, amount = 1, channel = 0, part = 0) {
    findSetting(kindOf(edits.byId(this.flow).get(to)!), key);
    const next = edits.drive(this.flow, to, { key, part, from: wireOf(it), channel, amount });
    if (next === this.flow)
      throw new Error(`${JSON.stringify(it)} can't drive ${key}: it is no signal, or it closes a circle.`);
    this.flow = next;
    return to;
  }
  /** Keys as pairs of a time and a value. */
  keys(to: number, key: string, list: [number, number][], ease: Ease = 'smooth') {
    findSetting(kindOf(edits.byId(this.flow).get(to)!), key);
    this.flow = edits.setKeys(
      this.flow,
      to,
      key,
      list.map(([time, value]) => ({ time, value, ease })),
    );
    return to;
  }
  /** A Formula with a line for each name. */
  formula(name: string, lines: Record<string, string>, inputs: (Ref | null)[] = []) {
    return this.add(
      'formula',
      {
        code: Object.entries(lines)
          .map(([key, it]) => `${key} = ${it}`)
          .join('\n'),
      },
      inputs,
      name,
    );
  }
  group(name: string, ...ids: number[]) {
    const [flow, id] = edits.group(this.flow, new Set(ids), name);
    this.flow = tidied(flow, id);
    return id;
  }
  repeat(name: string, settings: Record<string, SettingValue | boolean>, ...ids: number[]) {
    const id = this.group(name, ...ids);
    this.flow = edits.setRepeats(this.flow, id, true);
    return this.set(id, settings, KINDS.get(REPEAT)!);
  }
  /** Folds all that `make` adds into a group with this name. */
  part<T>(name: string, make: () => T): T {
    const had = new Set(this.flow.nodes.map((it) => it.id));
    const out = make();
    const mine = this.flow.nodes.filter((it) => !had.has(it.id) && it.within === undefined).map((it) => it.id);
    if (mine.length > 1) this.group(name, ...mine);
    return out;
  }
  /** The project as a file, laid out. */
  toString() {
    return write(tidied(this.flow));
  }
}
