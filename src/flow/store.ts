import { useSyncExternalStore } from 'react';
import { emptyFlow, type Flow, type FlowNode } from './types.ts';

const MOST_UNDO = 200;

/** The open project, what is selected in it, and undo. */
let drags = 0;
/** For all the changes of one drag. */
export const newDrag = () => ++drags;

export class Store {
  flow: Flow = emptyFlow();
  selected: ReadonlySet<number> = new Set();
  /** The group that is open. */
  within: number | undefined = undefined;
  isSaved = true;
  /** Goes up when another project is opened. */
  opened = 0;
  private past: Flow[] = [];
  private future: Flow[] = [];
  private lastMerge: string | number = '';
  private lastTime = 0;
  private listeners = new Set<() => void>();

  subscribe = (it: () => void) => {
    this.listeners.add(it);
    return () => void this.listeners.delete(it);
  };
  private tell() {
    this.listeners.forEach((it) => it());
  }

  /**
   * Changes with the same `merge` soon after each other are one step of undo, as for a slider. With a number, from
   * `newDrag`, they are however long it takes.
   */
  edit(change: (flow: Flow) => Flow, merge: string | number = '') {
    const next = change(this.flow);
    if (next === this.flow) return;
    const now = performance.now();
    if (!merge || merge !== this.lastMerge || (typeof merge === 'string' && now - this.lastTime > 1200))
      this.past = [...this.past.slice(1 - MOST_UNDO), this.flow];
    this.lastMerge = merge;
    this.lastTime = now;
    this.future = [];
    this.flow = next;
    this.isSaved = false;
    this.check();
    this.tell();
  }
  /** What is selected or open may be gone. */
  private check() {
    const ids = new Set(this.flow.nodes.map((it) => it.id));
    if (this.within !== undefined && !ids.has(this.within)) this.within = undefined;
    if ([...this.selected].some((id) => !ids.has(id)))
      this.selected = new Set([...this.selected].filter((id) => ids.has(id)));
  }
  private step(from: 'past' | 'future', to: 'past' | 'future') {
    const next = this[from].at(-1);
    if (!next) return;
    this[from] = this[from].slice(0, -1);
    this[to] = [...this[to], this.flow];
    this.flow = next;
    this.lastMerge = '';
    this.isSaved = false;
    this.check();
    this.tell();
  }
  undo = () => this.step('past', 'future');
  redo = () => this.step('future', 'past');
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  open(flow: Flow, isSaved = true) {
    this.opened++;
    this.flow = flow;
    this.past = [];
    this.future = [];
    this.selected = new Set();
    this.within = undefined;
    this.isSaved = isSaved;
    this.tell();
  }
  markSaved() {
    this.isSaved = true;
    this.tell();
  }
  select(ids: Iterable<number>) {
    const next = new Set(ids);
    if (next.size === this.selected.size && [...next].every((id) => this.selected.has(id))) return;
    this.selected = next;
    this.tell();
  }
  enter(group: number | undefined) {
    this.within = group;
    this.selected = new Set();
    this.tell();
  }
  node(id: number): FlowNode | undefined {
    return this.flow.nodes.find((it) => it.id === id);
  }
}

export function useStore<T>(store: Store, get: (store: Store) => T): T {
  return useSyncExternalStore(store.subscribe, () => get(store));
}
