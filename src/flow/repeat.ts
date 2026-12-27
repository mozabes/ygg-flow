/**
 * Repeat, written out: the engine and the page only know plain nodes, so what is inside a Repeat becomes that many
 * nodes, and a node that puts the results together. Only what differs between the copies is made more than once.
 */
import { REPEAT, isFold, newNode, type Flow, type FlowNode, type From } from './types.ts';

/** These don't look at the timeline, so each copy has the same, however much later it is. */
const STILL = new Set([
  'slider',
  'button',
  'pad',
  'mouse',
  'keyboard',
  'gamepad',
  'clock',
  'messages',
  'microphone',
  'tabSound',
  'audio',
  'camera',
  'window',
  'midi',
  'picture',
  'table',
  'svg',
  'model',
  'whichCopy',
  'extrude',
  'material',
  'light',
  'sweep',
  'relief',
  'reflect',
  'movement',
  'hands',
  'body',
  'people',
]);
/** The ids of copies start here. The engine reads them as f32s in places, which are exact up to twice this. */
const FIRST = 2 ** 23;

export interface Spread {
  flow: Flow;
  /** The other copies of a node. */
  copies: Map<number, number[]>;
  /** What an output is outside of the Repeats that its node is in, seen from a node or a group. */
  outputOf(from: From, viewer: number): From;
}

/** `names` keeps the ids of copies, so that they stay the same through changes of the project. */
export function spread(flow: Flow, names: Map<string, number>): Spread {
  const repeats = flow.nodes.filter((it) => it.kind === REPEAT);
  const copies = new Map<number, number[]>();
  if (!repeats.length) return { flow, copies, outputOf: (from) => from };
  const nodes = new Map(flow.nodes.map((it) => [it.id, it]));
  const joins = new Set<number>();
  const joined = new Map<string, From>();
  const named = (key: string) => {
    if (!names.has(key)) names.set(key, FIRST + names.size);
    return names.get(key)!;
  };
  /** The Repeats around a node, from the inside out. */
  const around = (id: number) => {
    const all: number[] = [];
    for (let at = nodes.get(id)?.within, i = 0; at !== undefined && i < 1000; at = nodes.get(at)?.within, i++)
      if (nodes.get(at)?.kind === REPEAT) all.push(at);
    return all;
  };
  /** An output past the Repeats that its node is in, but not past those in `near`. */
  const outOf = (from: From, near: Set<number>) =>
    around(from.node).reduce(
      (it, repeat) => (near.has(repeat) ? it : (joined.get(`${repeat}:${it.node}:${it.output}`) ?? it)),
      from,
    );
  const isContainer = (it: FlowNode) => isFold(it) && !joins.has(it.id);
  // Those inside others go first, and are then copied as plain nodes.
  for (const repeat of [...repeats].sort((a, b) => around(b.id).length - around(a.id).length)) {
    const count = Math.max(1, Math.round(Number(repeat.settings.count)));
    const later = Number(repeat.settings.later);
    const inside = new Map([...nodes].filter(([id, it]) => !isContainer(it) && around(id).includes(repeat.id)));
    const users = new Map<number, number[]>();
    for (const it of inside.values())
      for (const from of sourcesOf(it)) users.set(from.node, [...(users.get(from.node) ?? []), it.id]);
    const differs = new Set<number>();
    const waiting = [...inside.values()]
      .filter((it) =>
        it.kind === 'whichCopy'
          ? !it.copy
          : later !== 0 && (!STILL.has(it.kind) || Object.keys(it.keys).length > 0 || it.clip),
      )
      .map((it) => it.id);
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      if (differs.has(id)) continue;
      differs.add(id);
      waiting.push(...(users.get(id) ?? []));
    }
    const nameOf = (id: number, k: number) => (k && differs.has(id) ? named(`${repeat.id}/${k}/${id}`) : id);
    for (const id of differs) {
      const it = inside.get(id)!;
      for (let k = 0; k < count; k++) {
        const made = rewired(
          {
            ...it,
            id: nameOf(id, k),
            later: (it.later ?? 0) + k * later,
            ...(it.kind === 'whichCopy' && !it.copy && { copy: [k, count] }),
          },
          (from) => ({ ...from, node: nameOf(from.node, k) }),
        );
        nodes.set(made.id, made);
        if (joins.has(id)) joins.add(made.id);
        if (k) copies.set(id, [...(copies.get(id) ?? []), made.id]);
      }
    }
    // What leaves the Repeat comes from all copies together.
    const join = (from: From): From => {
      const key = `${repeat.id}:${from.node}:${from.output}`;
      if (!joined.has(key)) {
        const id = named(key);
        const inputs = Object.fromEntries(
          Array.from({ length: count }, (_, k) => [k, { ...from, node: nameOf(from.node, k) }]),
        );
        nodes.set(id, { ...newNode(REPEAT, id, 0, 0), settings: repeat.settings, inputs, within: repeat.within });
        joins.add(id);
        joined.set(key, { node: id, output: 0 });
      }
      return joined.get(key)!;
    };
    for (const it of [...nodes.values()]) {
      if (it.id === repeat.id || !around(it.id).includes(repeat.id)) {
        if (isContainer(it))
          it.shows?.outputs.forEach((from) => {
            if (inside.has(from.node)) join(outOf(from, new Set([repeat.id, ...around(repeat.id)])));
          });
        else if (sourcesOf(it).some((from) => inside.has(from.node)))
          nodes.set(
            it.id,
            rewired(it, (from) => (inside.has(from.node) ? join(from) : from)),
          );
      }
    }
  }
  return {
    flow: { ...flow, nodes: [...nodes.values()].filter((it) => !isContainer(it)) },
    copies,
    outputOf: (from, viewer) => outOf(from, new Set(around(viewer))),
  };
}

const sourcesOf = (it: FlowNode) => [...Object.values(it.inputs), ...it.drives.map((d) => d.from)];
const rewired = (it: FlowNode, to: (from: From) => From): FlowNode => ({
  ...it,
  inputs: Object.fromEntries(Object.entries(it.inputs).map(([input, from]) => [input, to(from)])),
  drives: it.drives.map((d) => ({ ...d, from: to(d.from) })),
});
