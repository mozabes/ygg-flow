/** What is different between a project and the one before. A project can have large files, and an edit is one node. */
import type { Asset, Flow, FlowNode } from './types.ts';

export interface Change {
  rest: Omit<Flow, 'nodes' | 'files'>;
  /** The ids of all nodes, in their order. */
  order: number[];
  /** Those that are new or changed. */
  nodes: FlowNode[];
  /** Those that are new or changed, and `null` for those that are gone. */
  files: Record<string, Asset | null>;
  /** Another project, and not the same one after an edit. All of it is here. */
  isOther: boolean;
}

/** Nodes and files that stay the same are the same objects, so comparing those is enough. */
export function changeOf(last: Flow | null, flow: Flow, isOther: boolean): Change {
  const before = isOther ? null : last;
  const { nodes, files, ...rest } = flow;
  const known = new Set(before?.nodes);
  const old = before?.files ?? {};
  const gone = Object.keys(old).filter((name) => !files[name]);
  return {
    rest,
    order: nodes.map((it) => it.id),
    nodes: nodes.filter((it) => !known.has(it)),
    files: {
      ...Object.fromEntries(gone.map((name) => [name, null])),
      ...Object.fromEntries(Object.entries(files).filter(([name, it]) => old[name] !== it)),
    },
    isOther,
  };
}

/** The project after a change. */
export function changed(last: Flow | null, { rest, order, nodes, files, isOther }: Change): Flow {
  const before = isOther ? null : last;
  const all = new Map([...(before?.nodes ?? []), ...nodes].map((it) => [it.id, it]));
  const kept = Object.entries({ ...before?.files, ...files }).filter((it): it is [string, Asset] => !!it[1]);
  return { ...rest, nodes: order.map((id) => all.get(id)!), files: Object.fromEntries(kept) };
}
