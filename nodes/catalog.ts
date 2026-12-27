/**
 * Every node: what goes in, what comes out, and its settings. The editor draws nodes from this, and
 * `scripts/generate.ts` makes the engine's half of it, so the two can't disagree. `groups/` has the nodes themselves.
 */
import { CODE } from './groups/code.ts';
import { IMAGES } from './groups/images.ts';
import { NOTES } from './groups/notes.ts';
import { OUTPUT } from './groups/output.ts';
import { POINTS } from './groups/points.ts';
import { REPEAT } from './groups/repeat.ts';
import { SHAPES } from './groups/shapes.ts';
import { SIGNALS } from './groups/signals.ts';
import { SOURCES } from './groups/sources.ts';
import { TABLES } from './groups/tables.ts';
import { GROUPS, type Group, type Kinds, type NodeKind } from './kinds.ts';

export * from './choices.ts';
export * from './kinds.ts';
export * from './startCode.ts';

const BY_GROUP: Record<Group, Kinds> = {
  Sources: SOURCES,
  Signals: SIGNALS,
  Images: IMAGES,
  Shapes: SHAPES,
  'Points and meshes': POINTS,
  Tables: TABLES,
  Repeat: REPEAT,
  Code: CODE,
  Output: OUTPUT,
  Notes: NOTES,
};
/** In the order of the groups. The engine counts its kinds by it. */
export const CATALOG: NodeKind[] = GROUPS.flatMap((group) => BY_GROUP[group].map((it) => ({ ...it, group })));
export const KINDS = new Map(CATALOG.map((it) => [it.kind, it]));
