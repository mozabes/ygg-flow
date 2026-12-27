/** Changes to a project. Each gives a new one, and nodes that stay the same are the same objects. */
import {
  GROUP,
  REPEAT,
  canConnect,
  dependsOn,
  isFold,
  kindOf,
  newNode,
  outputType,
  portsOf,
  settingOf,
  type Drive,
  type Flow,
  type FlowNode,
  type From,
  type Key,
  type SettingValue,
  type Shows,
} from './types.ts';

export const byId = (flow: Flow) => new Map(flow.nodes.map((it) => [it.id, it]));
export const nextId = (flow: Flow) => flow.nodes.reduce((most, it) => Math.max(most, it.id), 0) + 1;

export function change(flow: Flow, id: number, to: Partial<FlowNode> | ((node: FlowNode) => Partial<FlowNode>)): Flow {
  return {
    ...flow,
    nodes: flow.nodes.map((it) => (it.id === id ? { ...it, ...(typeof to === 'function' ? to(it) : to) } : it)),
  };
}

export function add(flow: Flow, kind: string, x: number, y: number, within?: number): [Flow, number] {
  const id = nextId(flow);
  const node = newNode(kind, id, Math.round(x), Math.round(y));
  if (within !== undefined) node.within = within;
  return [{ ...flow, nodes: [...flow.nodes, node] }, id];
}

export function move(flow: Flow, ids: Set<number>, dx: number, dy: number): Flow {
  return {
    ...flow,
    nodes: flow.nodes.map((it) =>
      ids.has(it.id) ? { ...it, x: Math.round(it.x + dx), y: Math.round(it.y + dy) } : it,
    ),
  };
}

export function set(flow: Flow, id: number, key: string, value: SettingValue): Flow {
  return change(flow, id, (it) => ({ settings: { ...it.settings, [key]: value } }));
}

export function connect(flow: Flow, from: From, to: number, input: number): Flow {
  if (!canConnect(byId(flow), from, to, input)) return flow;
  return change(flow, to, (it) => ({ inputs: { ...it.inputs, [input]: from } }));
}
export function disconnect(flow: Flow, to: number, input: number): Flow {
  return change(flow, to, (it) => {
    const { [input]: _, ...inputs } = it.inputs;
    return { inputs };
  });
}

export function drive(flow: Flow, id: number, drive: Drive): Flow {
  const nodes = byId(flow);
  const node = nodes.get(id);
  if (!node || outputType(nodes, drive.from) !== 'signal' || dependsOn(nodes, drive.from.node, id)) return flow;
  return change(flow, id, (it) => ({
    drives: [...it.drives.filter((d) => d.key !== drive.key || d.part !== drive.part), drive],
  }));
}
/** A signal that moves a setting through a good part of its range. */
export function driveFor(node: FlowNode, key: string, from: From): Drive {
  const setting = settingOf(node, key);
  const reach = setting?.kind === 'number' ? setting.max - setting.min : 1;
  const step = setting?.kind === 'number' ? setting.step : 0.01;
  return {
    key,
    part: 0,
    from,
    channel: 0,
    amount: Number(Math.max(step, reach > 50 ? reach / 8 : reach / 4).toPrecision(2)),
  };
}
export const undrive = (flow: Flow, id: number, key: string, part = 0) =>
  change(flow, id, (it) => ({ drives: it.drives.filter((d) => d.key !== key || d.part !== part) }));

const isAt = (time: number) => (it: Key) => Math.abs(it.time - time) <= 0.005;
export const keyAt = (node: FlowNode | undefined, key: string, time: number) => node?.keys[key]?.find(isAt(time));
/** Puts a key at a time, in place of one that is there. With `from`, the key that was there moves to it. */
export function setKey(flow: Flow, id: number, key: string, at: Key, from = at.time): Flow {
  const others = byId(flow).get(id)?.keys[key] ?? [];
  return setKeys(flow, id, key, [...others.filter((it) => !isAt(at.time)(it) && !isAt(from)(it)), at]);
}
export const removeKey = (flow: Flow, id: number, key: string, time: number) =>
  setKeys(
    flow,
    id,
    key,
    (byId(flow).get(id)?.keys[key] ?? []).filter((it) => !isAt(time)(it)),
  );
export function setKeys(flow: Flow, id: number, key: string, keys: Key[]): Flow {
  return change(flow, id, (it) => {
    const { [key]: _, ...rest } = it.keys;
    return { keys: keys.length ? { ...it.keys, [key]: [...keys].sort((a, b) => a.time - b.time) } : rest };
  });
}

/** These nodes, and all that is inside the groups among them. */
export function withInside(flow: Flow, ids: Iterable<number>): Set<number> {
  const all = new Set(ids);
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const it of flow.nodes) if (it.within !== undefined && all.has(it.within)) all.add(it.id);
  }
  return all;
}

export function remove(flow: Flow, ids: Iterable<number>): Flow {
  const gone = withInside(flow, ids);
  if (!gone.size) return flow;
  return {
    ...flow,
    nodes: flow.nodes
      .filter((it) => !gone.has(it.id))
      .map((it) => {
        const lostWire = Object.values(it.inputs).some((from) => gone.has(from.node));
        const lostDrive = it.drives.some((d) => gone.has(d.from.node));
        const shows = it.shows && cleaned(it.shows, (id) => !gone.has(id));
        if (!lostWire && !lostDrive && !shows) return it;
        return {
          ...it,
          drives: it.drives.filter((d) => !gone.has(d.from.node)),
          ...(shows && { shows }),
          inputs: Object.fromEntries(Object.entries(it.inputs).filter(([, from]) => !gone.has(from.node))),
        };
      }),
  };
}
const cleaned = (shows: Shows, stays: (id: number) => boolean): Shows => ({
  inputs: shows.inputs.filter((it) => stays(it.node)),
  outputs: shows.outputs.filter((it) => stays(it.node)),
  settings: shows.settings.filter((it) => stays(it.node)),
});

/** Takes a node out, and joins what came in to what went out if they are of one type. */
export function removeAndJoin(flow: Flow, ids: Set<number>): Flow {
  let next = flow;
  if (ids.size === 1) {
    const [id] = ids;
    const node = byId(flow).get(id);
    const first = node?.inputs[0];
    if (first) {
      for (const it of flow.nodes) {
        for (const [input, from] of Object.entries(it.inputs))
          if (from.node === id && it.id !== id) next = connect(next, first, it.id, Number(input));
      }
    }
  }
  return remove(next, ids);
}

/** Puts a node into a wire, if it takes what the wire has and makes the same. */
export function putIn(flow: Flow, id: number, to: number, input: number): Flow {
  const node = byId(flow).get(id);
  const from = byId(flow).get(to)?.inputs[input];
  if (!node || !from || id === to || from.node === id) return flow;
  const outputs = kindOf(node).outputs.map((_, output) => output);
  for (const [i] of kindOf(node).inputs.entries()) {
    if (node.inputs[i]) continue;
    const first = connect(flow, from, id, i);
    if (first === flow) continue;
    for (const output of outputs) {
      const both = connect(first, { node: id, output }, to, input);
      if (both !== first) return both;
    }
  }
  return flow;
}

/** Copies nodes, with the wires between them. Wires from other nodes stay if `keepsOutside`. */
export function paste(
  flow: Flow,
  nodes: FlowNode[],
  dx: number,
  dy: number,
  within: number | undefined,
  keepsOutside: boolean,
): [Flow, Set<number>] {
  let next = nextId(flow);
  const names = new Map(nodes.map((it) => [it.id, next++]));
  const there = new Set(flow.nodes.map((it) => it.id));
  const moved = (from: From): From | null => {
    const inside = names.get(from.node);
    return inside !== undefined ? { ...from, node: inside } : keepsOutside && there.has(from.node) ? from : null;
  };
  const copies = nodes.map((it): FlowNode => {
    const isOutside = it.within === undefined || !names.has(it.within);
    return {
      ...structuredClone(it),
      id: names.get(it.id)!,
      within: isOutside ? within : names.get(it.within!),
      x: it.x + (isOutside ? dx : 0),
      y: it.y + (isOutside ? dy : 0),
      inputs: Object.fromEntries(
        Object.entries(it.inputs).flatMap(([input, from]) => {
          const to = moved(from);
          return to ? [[input, to]] : [];
        }),
      ),
      drives: it.drives.flatMap((d) => {
        const from = moved(d.from);
        return from ? [{ ...d, from }] : [];
      }),
      ...(it.shows && {
        shows: {
          inputs: it.shows.inputs.map((p) => ({ ...p, node: names.get(p.node) ?? -1 })),
          outputs: it.shows.outputs.map((p) => ({ ...p, node: names.get(p.node) ?? -1 })),
          settings: it.shows.settings.map((p) => ({ ...p, node: names.get(p.node) ?? -1 })),
        },
      }),
    };
  });
  const top = copies.filter((it) => it.within === within).map((it) => it.id);
  return [{ ...flow, nodes: [...flow.nodes, ...copies] }, new Set(top)];
}

/** Folds nodes into one. It shows what was wired to the outside, and what nothing inside uses. */
export function group(flow: Flow, ids: Set<number>, name: string): [Flow, number] {
  const id = nextId(flow);
  const chosen = flow.nodes.filter((it) => ids.has(it.id));
  const inside = withInside(flow, ids);
  const inner = flow.nodes.filter((it) => inside.has(it.id));
  const shows: Shows = { inputs: [], outputs: [], settings: [] };
  for (const it of inner) {
    kindOf(it).inputs.forEach((port, input) => {
      const from = it.inputs[input];
      if (from ? !inside.has(from.node) : !port.optional) shows.inputs.push({ node: it.id, input });
    });
    kindOf(it).outputs.forEach((_, output) => {
      const uses = flow.nodes.filter((n) =>
        [...Object.values(n.inputs), ...n.drives.map((d) => d.from)].some(
          (from) => from.node === it.id && from.output === output,
        ),
      );
      if (uses.some((n) => !inside.has(n.id)) || (!uses.length && output === 0))
        shows.outputs.push({ node: it.id, output });
    });
  }
  const middle = (key: 'x' | 'y') =>
    Math.round(chosen.reduce((sum, it) => sum + it[key], 0) / Math.max(1, chosen.length));
  const node: FlowNode = { ...newNode(GROUP, id, middle('x'), middle('y')), name, shows, within: chosen[0]?.within };
  return [{ ...flow, nodes: [...flow.nodes.map((it) => (ids.has(it.id) ? { ...it, within: id } : it)), node] }, id];
}
export function ungroup(flow: Flow, id: number): Flow {
  const node = byId(flow).get(id);
  if (!node || !isFold(node)) return flow;
  return {
    ...flow,
    nodes: flow.nodes
      .filter((it) => it.id !== id)
      .map((it) => (it.within === id ? { ...it, within: node.within } : it)),
  };
}
/** A place to the left of all that is in a group. */
export function leftOf(flow: Flow, within: number): [number, number] {
  const all = flow.nodes.filter((it) => it.within === within);
  return all.length ? [Math.min(...all.map((it) => it.x)) - WIDTH - 84, Math.min(...all.map((it) => it.y))] : [0, 0];
}
/** Makes a group into a Repeat, or back. */
export function setRepeats(flow: Flow, id: number, repeats: boolean): Flow {
  return change(flow, id, (it) =>
    isFold(it)
      ? {
          kind: repeats ? REPEAT : GROUP,
          settings: repeats ? newNode(REPEAT, 0, 0, 0).settings : {},
          name: it.name === 'Group' ? undefined : it.name,
        }
      : {},
  );
}
/** A Repeat with something in it that shows how it works: a row of stars, each with its own place. */
export function addRepeat(flow: Flow, x: number, y: number, within?: number): [Flow, number] {
  let which = 0;
  let star = 0;
  let id = 0;
  [flow, which] = add(flow, 'whichCopy', 0, 0, within);
  [flow, star] = add(flow, 'star', WIDTH + 84, 0, within);
  flow = drive(set(flow, star, 'size', 0.2), star, {
    key: 'x',
    part: 0,
    from: { node: which, output: 0 },
    channel: 1,
    amount: 0.75,
  });
  [flow, id] = group(flow, new Set([which, star]), 'Repeat');
  flow = change(setRepeats(flow, id, true), id, {
    name: undefined,
    x: Math.round(x),
    y: Math.round(y),
    shows: { inputs: [], outputs: [{ node: star, output: 0 }], settings: [] },
  });
  return [flow, id];
}

/** Shows a part of an inner node on its group, or hides it. */
export function toggleShown(flow: Flow, group: number, side: keyof Shows, node: number, which: number | string): Flow {
  return change(flow, group, (it) => {
    const shows = it.shows ?? { inputs: [], outputs: [], settings: [] };
    const field = side === 'inputs' ? 'input' : side === 'outputs' ? 'output' : 'key';
    const list = shows[side] as { node: number }[];
    const isSame = (p: { node: number }) => p.node === node && (p as Record<string, unknown>)[field] === which;
    return {
      shows: {
        ...shows,
        [side]: list.some(isSame) ? list.filter((p) => !isSame(p)) : [...list, { node, [field]: which }],
      },
    };
  });
}

/** Files that no node uses any more don't have to be saved. */
export function withoutUnusedFiles(flow: Flow): Flow {
  const used = new Set(flow.nodes.map((it) => it.settings.file));
  const files = Object.fromEntries(Object.entries(flow.files).filter(([name]) => used.has(name)));
  return Object.keys(files).length === Object.keys(flow.files).length ? flow : { ...flow, files };
}

export const WIDTH = 216;
export const HEADER = 38;
export const PREVIEW = 122;
export const PORT = 28;
/** The height of a node's picture, if it isn't hidden. A group shows what its first output makes, if it has one. */
export const previewOf = (node: FlowNode) =>
  node.hidesPreview || (isFold(node) && !node.shows?.outputs.length) ? 0 : PREVIEW;
/** Lays nodes out from left to right, each one after what goes into it. */
export function tidy(flow: Flow, within: number | undefined, heightOf: (node: FlowNode) => number): Flow {
  const shown = flow.nodes.filter((it) => it.within === within);
  const ids = new Map<number, number>();
  const nodes = byId(flow);
  const outer = (id: number): number | undefined => {
    for (let it = nodes.get(id); it; it = it.within === undefined ? undefined : nodes.get(it.within))
      if (it.within === within) return it.id;
    return undefined;
  };
  const sources = new Map(shown.map((it) => [it.id, new Set<number>()]));
  const ports = new Map<string, number>();
  for (const it of flow.nodes) {
    const to = outer(it.id);
    if (to === undefined) continue;
    for (const [input, from] of [...Object.entries(it.inputs), ...it.drives.map((d) => ['-1', d.from] as const)]) {
      const source = outer(from.node);
      if (source !== undefined && source !== to && !(it.kind === 'feedback' && input === '0')) {
        sources.get(to)?.add(source);
        ports.set(
          `${source} ${to}`,
          Math.max(
            0,
            portsOf(nodes, nodes.get(to)!).inputs.findIndex(
              (port) => port.node === it.id && port.index === Number(input),
            ),
          ),
        );
      }
    }
  }
  const depth = (id: number, seen: Set<number>): number => {
    if (ids.has(id)) return ids.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const it = Math.max(-1, ...[...(sources.get(id) ?? [])].map((s) => depth(s, seen))) + 1;
    ids.set(id, it);
    return it;
  };
  shown.forEach((it) => depth(it.id, new Set()));
  // Then as far to the right as what it feeds allows, so that wires are short. A loop's Feedback stands before its
  // loop.
  const targets = new Map(shown.map((it) => [it.id, [] as number[]]));
  for (const [to, all] of sources) for (const it of all) targets.get(it)!.push(to);
  for (const it of [...shown].sort((a, b) => ids.get(b.id)! - ids.get(a.id)!)) {
    const next = targets
      .get(it.id)!
      .map((to) => ids.get(to)!)
      .filter((to) => to > ids.get(it.id)!);
    if (next.length) ids.set(it.id, Math.min(...next) - 1);
  }
  const columns: FlowNode[][] = [];
  for (const it of [...shown].sort((a, b) => a.y - b.y)) (columns[ids.get(it.id)!] ??= []).push(it);
  const places = new Map<number, [number, number]>(shown.map((it) => [it.id, [ids.get(it.id)! * (WIDTH + 64), 0]]));
  // What goes into a lower port stands lower.
  const middle = (list: number[], of: number) =>
    list.reduce((sum, id) => sum + places.get(id)![1] + (ports.get(`${of} ${id}`) ?? 0) * PORT, 0) / list.length;
  // Each column settles beside its neighbours, from the right and from the left in turn, so that wires cross less.
  for (let turn = 0; turn < 8; turn++) {
    for (let i = 0; i < columns.length; i++) {
      const column = columns[turn % 2 ? i : columns.length - 1 - i];
      if (!column) continue;
      const wanted = new Map(
        column.map((it) => {
          const [first, second] =
            turn % 2
              ? [[...sources.get(it.id)!], targets.get(it.id)!]
              : [targets.get(it.id)!, [...sources.get(it.id)!]];
          return [
            it.id,
            first.length ? middle(first, it.id) : second.length ? middle(second, it.id) : places.get(it.id)![1],
          ];
        }),
      );
      column.sort((a, b) => wanted.get(a.id)! - wanted.get(b.id)!);
      let y = -Infinity;
      let off = 0;
      for (const it of column) {
        y = Math.max(y, wanted.get(it.id)!);
        places.get(it.id)![1] = y;
        off += y - wanted.get(it.id)!;
        y += heightOf(it) + 40;
      }
      for (const it of column) places.get(it.id)![1] -= off / column.length;
    }
  }
  const top = Math.min(0, ...[...places.values()].map((it) => it[1]));
  for (const it of places.values()) it[1] = Math.round(it[1] - top);
  return {
    ...flow,
    nodes: flow.nodes.map((it) => {
      const at = places.get(it.id);
      return at ? { ...it, x: at[0], y: at[1] } : it;
    }),
  };
}
