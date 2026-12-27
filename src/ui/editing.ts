/** What a person does to the open project: adding nodes, and changing those that are selected. */
import { CATALOG } from '../../nodes/catalog.ts';
import * as edits from '../flow/edits.ts';
import type { Store } from '../flow/store.ts';
import { REPEAT, canConnect, isFold, type Flow, type FlowNode, type From } from '../flow/types.ts';
import { CONTROLS } from './Controls.tsx';
import type { Saved } from './files.ts';
import { heightOf } from './graph/wires.ts';

type Place = [number, number];
/** How far a copy is from what it is a copy of. */
const STEP = 44;

export class Editing {
  private copied: { nodes: FlowNode[]; files: Flow['files']; times: number } | null = null;

  constructor(private readonly store: Store) {}

  /** Selects what a change has made. */
  private make(change: (flow: Flow) => [Flow, number | Iterable<number>]) {
    let made: number | Iterable<number> = [];
    this.store.edit((flow) => {
      const [next, ids] = change(flow);
      made = ids;
      return next;
    });
    this.store.select(typeof made === 'number' ? [made] : made);
  }
  private paste(nodes: FlowNode[], [x, y]: Place, keepsOutside: boolean, files: Flow['files'] = {}) {
    if (!nodes.length) return;
    this.make((flow) =>
      edits.paste({ ...flow, files: { ...files, ...flow.files } }, nodes, x, y, this.store.within, keepsOutside),
    );
  }
  /** The nodes that are selected, with all that is inside of them. */
  private chosen() {
    const { flow, selected } = this.store;
    const inside = edits.withInside(flow, selected);
    return flow.nodes.filter((it) => inside.has(it.id));
  }
  private level() {
    return this.store.flow.nodes.filter((it) => it.within === this.store.within);
  }
  /** Turns something off for all of these nodes, or on again if it is off for each one. */
  private turn(key: 'isSkipped' | 'hidesPreview', has: (it: FlowNode) => boolean) {
    const all = [...this.store.selected].map((id) => this.store.node(id)!).filter(has);
    const is = !all.every((it) => it[key]) || undefined;
    if (all.length) this.store.edit((flow) => all.reduce((it, { id }) => edits.change(it, id, { [key]: is }), flow));
  }

  // ── Adding ──

  /** With `from`, a wire goes into it, and with `into`, it goes into a wire: that of an input of a node. */
  add(kind: string, [x, y]: Place, { from, into }: { from?: From; into?: Place | null } = {}) {
    const { within } = this.store;
    this.make((flow) => {
      const [next, id] =
        kind === REPEAT
          ? edits.addRepeat(flow, x, y, within)
          : edits.add(flow, kind, Math.round(x), Math.round(y), within);
      if (into) return [edits.putIn(next, id, ...into), id];
      if (!from) return [next, id];
      const nodes = edits.byId(next);
      const ports = CATALOG.find((it) => it.kind === kind)!.inputs;
      const input = ports.findIndex((_, i) => canConnect(nodes, from, id, i));
      return [input < 0 ? next : edits.connect(next, from, id, input), id];
    });
  }
  /** A group from the library. */
  addSaved({ nodes, files }: Saved, at: Place) {
    const top = nodes.find((it) => it.within === undefined || !nodes.some((o) => o.id === it.within))!;
    this.paste(nodes, [at[0] - top.x, at[1] - top.y], false, files);
  }
  /** Beside what is at this place, so that a new node covers nothing. */
  freePlace([x, y]: Place): Place {
    const level = this.level();
    while (level.some((it) => Math.abs(it.x - x) < 40 && Math.abs(it.y - y) < 40)) {
      x += STEP;
      y += STEP;
    }
    return [x, y];
  }

  // ── What is selected ──

  selectAll = () => this.store.select(this.level().map((it) => it.id));
  copy = () => {
    if (this.store.selected.size) this.copied = { nodes: this.chosen(), files: this.store.flow.files, times: 0 };
  };
  cut = () => {
    this.copy();
    this.remove();
  };
  pasteCopied = () => {
    if (!this.copied) return;
    const by = STEP * ++this.copied.times;
    this.paste(this.copied.nodes, [by, by], false, this.copied.files);
  };
  duplicate = () => this.paste(this.chosen(), [STEP, STEP], true);
  remove = () => this.store.edit((flow) => edits.removeAndJoin(flow, new Set(this.store.selected)));
  group = () => {
    const { selected } = this.store;
    if (selected.size) this.make((flow) => edits.group(flow, new Set(selected), 'Group'));
  };
  ungroup = () => {
    for (const id of this.store.selected) this.store.edit((flow) => edits.ungroup(flow, id));
  };
  /** A group becomes a Repeat or a group again, and other nodes are folded into a Repeat. */
  repeat = () => {
    const { selected } = this.store;
    const [id] = selected;
    const only = selected.size === 1 ? this.store.node(id) : undefined;
    if (only && isFold(only)) this.store.edit((flow) => edits.setRepeats(flow, id, only.kind !== REPEAT));
    else if (selected.size)
      this.make((flow) => {
        const [next, made] = edits.group(flow, new Set(selected), 'Group');
        return [edits.setRepeats(next, made, true), made];
      });
  };
  skip = () => this.turn('isSkipped', (it) => !isFold(it));
  hidePreviews = () => this.turn('hidesPreview', (it) => !CONTROLS.has(it.kind));
  tidy() {
    const nodes = edits.byId(this.store.flow);
    this.store.edit((flow) => edits.tidy(flow, this.store.within, (it) => heightOf(nodes, it)));
  }
  leaveGroup() {
    const { within } = this.store;
    if (within !== undefined) this.store.enter(this.store.node(within)?.within);
  }
}
