import { CommandPalette, type Command } from '@mozabes/ygg-ui';
import { CATALOG } from '../../nodes/catalog.ts';
import * as edits from '../flow/edits.ts';
import type { Store } from '../flow/store.ts';
import { canConnect, newNode, type From } from '../flow/types.ts';
import type { Editing } from './editing.ts';
import { drivable } from './inspector/Drive.tsx';
import { Swatch, colorOf } from './Library.tsx';
import { useSession } from './session.ts';

/** Where a new node goes, and the wire that goes into it. */
export type Adding = { place: [number, number]; from?: From };
/** A signal that was dropped on a node, which has several settings for it. */
export type Driving = { node: number; from: From };

function kindsFor(store: Store, from?: From) {
  if (!from) return CATALOG;
  const nodes = edits.byId(store.flow);
  return CATALOG.filter((kind) => {
    const trial = new Map([...nodes, [-1, newNode(kind.kind, -1, 0, 0)] as const]);
    return kind.inputs.some((_, i) => canConnect(trial, from, -1, i));
  });
}

/** The list of nodes to add. */
export function AddPalette({ asked, editing, onClose }: { asked: Adding; editing: Editing; onClose(): void }) {
  const { store } = useSession();
  const { from, place } = asked;
  // With a wire, its first input is where that was dropped.
  const at: Adding['place'] = from ? [place[0], place[1] - edits.HEADER - edits.PREVIEW - edits.PORT / 2] : place;
  const commands = kindsFor(store, from).map((it): Command => ({
    id: it.kind,
    label: it.label,
    description: it.about,
    group: it.group,
    icon: <Swatch color={colorOf(it)} />,
    onSelect: () => editing.add(it.kind, at, { from }),
  }));
  return (
    <CommandPalette
      open
      onClose={onClose}
      commands={commands}
      placeholder={from ? 'What should it go into?' : 'Add a node'}
      emptyText="Nothing is called that."
    />
  );
}

/** The inputs and settings of a node that a signal can go to. */
export function DrivePalette({ asked: { node: id, from }, onClose }: { asked: Driving; onClose(): void }) {
  const { store } = useSession();
  const node = store.node(id);
  if (!node) return null;
  const nodes = edits.byId(store.flow);
  const inputs = CATALOG.find((it) => it.kind === node.kind)!
    .inputs.map((port, i): Command => ({
      id: `in${i}`,
      label: port.name,
      group: 'Inputs',
      onSelect: () => store.edit((it) => edits.connect(it, from, id, i)),
    }))
    .filter((_, i) => canConnect(nodes, from, id, i));
  const settings = drivable(node).map((it): Command => ({
    id: it.key,
    label: it.label,
    group: 'Settings',
    onSelect: () => store.edit((flow) => edits.drive(flow, id, edits.driveFor(node, it.key, from))),
  }));
  return (
    <CommandPalette
      open
      onClose={onClose}
      commands={[...inputs, ...settings]}
      placeholder="What should it drive?"
      emptyText="Nothing here can be driven."
    />
  );
}
