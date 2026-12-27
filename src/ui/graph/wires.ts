import type { Wire } from '../../../nodes/catalog.ts';
import { HEADER, PORT, WIDTH, previewOf } from '../../flow/edits.ts';
import { outputType, portsOf, type Flow, type FlowNode } from '../../flow/types.ts';

/** Each type of wire has a color, which its ports and its nodes share. */
export const COLORS: Record<Wire | 'any', string> = {
  signal: 'var(--ygg-spectrum-amber)',
  event: 'var(--ygg-spectrum-coral)',
  image: 'var(--ygg-spectrum-violet)',
  shape: 'var(--flow-shape)',
  points: 'var(--ygg-spectrum-mint)',
  mesh: 'var(--ygg-spectrum-sky)',
  table: 'var(--flow-table)',
  any: 'var(--ygg-text-faint)',
};

export interface Nodes extends Map<number, FlowNode> {}

export function heightOf(nodes: Nodes, node: FlowNode): number {
  const { inputs, outputs } = portsOf(nodes, node);
  return HEADER + previewOf(node) + Math.max(inputs.length, outputs.length) * PORT + 10;
}
export function portPlace(node: FlowNode, side: 'input' | 'output', index: number): [number, number] {
  return [node.x + (side === 'input' ? 0 : WIDTH), node.y + HEADER + previewOf(node) + PORT * (index + 0.5) + 2];
}
/** Where a drive comes in: the node's title. */
export const drivePlace = (node: FlowNode): [number, number] => [node.x, node.y + HEADER / 2];

export interface Drawn {
  id: string;
  from: [number, number];
  to: [number, number];
  type: Wire | 'any';
  isDrive: boolean;
  target: number;
  input: number;
  key?: string;
  part?: number;
  source: number;
}

/** The wires that can be seen while a group is open, or none is. A wire into a group ends at its port. */
export function drawnWires(flow: Flow, nodes: Nodes, within: number | undefined): Drawn[] {
  const wires: Drawn[] = [];
  /** The node itself or the group around it that is on this level. */
  const shown = (id: number): FlowNode | undefined => {
    let it = nodes.get(id);
    while (it && it.within !== within) it = it.within === undefined ? undefined : nodes.get(it.within);
    return it;
  };
  const place = (id: number, side: 'input' | 'output', index: number, on: FlowNode): [number, number] => {
    if (on.id === id) return portPlace(on, side, index);
    const at = portsOf(nodes, on)[side === 'input' ? 'inputs' : 'outputs'].findIndex(
      (it) => it.node === id && it.index === index,
    );
    return at >= 0 ? portPlace(on, side, at) : side === 'input' ? drivePlace(on) : [on.x + WIDTH, on.y + HEADER / 2];
  };
  for (const node of flow.nodes) {
    const to = shown(node.id);
    if (!to) continue;
    for (const [input, from] of Object.entries(node.inputs)) {
      const source = shown(from.node);
      if (!source || (source === to && source.id !== node.id)) continue;
      wires.push({
        id: `${node.id}.${input}`,
        from: place(from.node, 'output', from.output, source),
        to: place(node.id, 'input', Number(input), to),
        type: outputType(nodes, from),
        isDrive: false,
        target: node.id,
        input: Number(input),
        source: from.node,
      });
    }
    for (const it of node.drives) {
      const source = shown(it.from.node);
      if (!source || source === to) continue;
      wires.push({
        id: `${node.id}:${it.key}.${it.part}`,
        from: place(it.from.node, 'output', it.from.output, source),
        to: drivePlace(to),
        type: 'signal',
        isDrive: true,
        target: node.id,
        input: -1,
        key: it.key,
        part: it.part,
        source: it.from.node,
      });
    }
  }
  return wires;
}

export function curve([x1, y1]: [number, number], [x2, y2]: [number, number]): string {
  if (x2 < x1 + 8) {
    // A wire back, as in a loop: under the nodes and up again.
    const low = Math.max(y1, y2) + 74;
    const out = 46;
    return (
      `M${x1},${y1} C${x1 + out},${y1} ${x1 + out},${low} ${x1 - 10},${low} L${x2 + 10},${low} C${x2 - out}` +
      `,${low} ${x2 - out},${y2} ${x2},${y2}`
    );
  }
  const pull = Math.max(28, Math.min(160, (x2 - x1) * 0.5));
  return `M${x1},${y1} C${x1 + pull},${y1} ${x2 - pull},${y2} ${x2},${y2}`;
}
