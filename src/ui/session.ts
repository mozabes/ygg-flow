import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { Summary } from '../engine/engine.ts';
import type { PageEngine } from '../engine/page/engine.ts';
import type { Camera, Shown, Told } from '../engine/sides.ts';
import { isFold, outputType } from '../flow/types.ts';
import { byId } from '../flow/edits.ts';
import type { Store } from '../flow/store.ts';

export interface Preview extends Omit<Shown, 'view' | 'isTold'> {
  canvas?: HTMLCanvasElement;
  /** What is in it now, and the names in it if they were asked for. */
  onSummary?: (it: Summary, names?: string) => void;
}
/** Charts and tables may take this many ms of a frame. With very many of them, each one is drawn less often. */
const FOR_CHARTS = 4;
/** A value that nobody read for so many slow turns is no longer watched. */
const FORGET = 3;

/** The project as it runs: what the page shows of the engine in the worker, and what it tells it. */
export class Session {
  time = 0;
  isPlaying = true;
  stats = { frames: 0, engine: 0 };
  private readonly previews = new Map<number, Preview>();
  /** What the engine told about previews that the page hasn't drawn yet, the oldest first. */
  private readonly told = new Map<number, Told>();
  private problems = new Map<number, string>();
  /** What the page watches in the engine, and in which slow turn somebody last read it. */
  private readonly watched = new Map<string, { value?: number | string; read: number }>();
  private seeks = 0;
  private asked = 0;
  private onSettled = () => {};
  private request = 0;
  private isNew = false;
  private count = 0;
  private slowTurns = 0;
  private frameListeners = new Set<() => void>();
  private slowListeners = new Set<() => void>();
  private playListeners = new Set<() => void>();
  private unsubscribe: () => void;

  constructor(
    readonly store: Store,
    readonly engine: PageEngine,
  ) {
    let { flow, opened } = store;
    engine.setFlow(flow, false);
    this.unsubscribe = store.subscribe(() => {
      if (store.flow === flow && store.opened === opened) return;
      engine.setFlow(store.flow, store.opened !== opened);
      ({ flow, opened } = store);
      if (this.time > flow.length) this.seek(0);
    });
    engine.hears = {
      frame: ({ time, seeks, values, stats }) => {
        // One from before a jump would go back for a moment.
        if (seeks === this.seeks) this.time = time;
        if (stats) this.stats = stats;
        for (const [key, value] of values) {
          const it = this.watched.get(key);
          if (it) it.value = value;
        }
        this.isNew = true;
        this.wake();
      },
      summaries: (all) => {
        for (const it of all) this.told.set(it[0], it);
        this.wake();
      },
      problems: (all) => {
        this.problems = new Map(all);
        this.slow();
      },
      settled: async (ticket) => {
        if (ticket !== this.asked) return;
        this.onSettled();
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      },
    };
    // Browsers only let sound start from a click or a key.
    addEventListener('pointerdown', this.allow);
    addEventListener('keydown', this.allow);
  }
  private allow = () => this.engine.sound.allow();

  /** What came from the engine is shown with the page's next frame, however much it was. */
  private wake() {
    this.request ||= requestAnimationFrame(this.turn);
  }
  private turn = () => {
    this.request = 0;
    const from = performance.now();
    const took: number[] = [];
    for (const [id, [, summary, names]] of this.told) {
      this.told.delete(id);
      took.push(id);
      this.previews.get(id)?.onSummary?.(summary, names);
      if (performance.now() - from > FOR_CHARTS) break;
    }
    if (took.length) this.engine.worker.tell('took', took);
    if (this.told.size) this.wake();
    if (!this.isNew) return;
    this.isNew = false;
    this.frameListeners.forEach((it) => it());
    if (++this.count % 10 === 0) this.slow();
  };
  private slow() {
    this.slowTurns++;
    this.slowListeners.forEach((it) => it());
    for (const [key, { read }] of this.watched) {
      if (this.slowTurns - read < FORGET) continue;
      this.watched.delete(key);
      this.engine.worker.tell('watch', key, false);
    }
  }

  // ── What the engine has ──

  /** The last value that the engine told. The first time, there is none yet. */
  private value(key: string) {
    let it = this.watched.get(key);
    if (!it) {
      this.watched.set(key, (it = { read: 0 }));
      this.engine.worker.tell('watch', key, true);
    }
    it.read = this.slowTurns;
    return it.value;
  }
  /** What a setting is now, with its keys and what drives it. */
  setting(node: number, slot: number) {
    return this.value(`setting ${node} ${slot}`) as number | undefined;
  }
  /** What a node remembers. */
  recall(node: number, slot: number) {
    return (this.value(`recall ${node} ${slot}`) as number | undefined) ?? -1;
  }
  /** The channels of a signal, or the rows of a table. */
  names(node: number, output: number) {
    return (this.value(`names ${node} ${output}`) as string | undefined) ?? '';
  }
  problemOf(id: number) {
    return this.problems.get(id);
  }

  // ── What is shown ──

  /** Adds what draws one node's result. */
  add({ canvas, onSummary, ...shown }: Preview) {
    const view = canvas && this.engine.view(canvas);
    const { id, set } = this.engine.preview({ ...shown, view, isTold: !!onSummary });
    this.previews.set(id, { canvas, onSummary, ...shown });
    return {
      setVisible: (isVisible: boolean) => set({ isVisible }),
      turn: (camera: Camera) => set({ camera }),
      remove: () => {
        set(null);
        this.previews.delete(id);
        this.told.delete(id);
        if (canvas) this.engine.leave(canvas);
      },
    };
  }

  /**
   * Starts the project over and runs its first seconds at once, in even steps and without the mouse, so that it always
   * comes to the same picture. `show` is called once it is there, and it only moves on after what that changed is on
   * the screen. Without that call, something later has taken its place.
   */
  settle(seconds: number, show = () => {}): Promise<void> {
    this.onSettled = show;
    return this.engine.worker.ask('settle', seconds, ++this.asked);
  }

  /** While a recording runs, or while nobody sees it, no frames run by themselves. */
  pause(isPaused: boolean) {
    this.engine.worker.tell('pause', isPaused);
  }
  /** While only the output is seen, nothing runs for the previews. */
  show(isShow: boolean) {
    this.engine.worker.tell('show', isShow);
  }
  play(isPlaying = !this.isPlaying) {
    this.isPlaying = isPlaying;
    this.engine.sound.allow();
    this.engine.worker.tell('play', isPlaying);
    this.playListeners.forEach((it) => it());
  }
  seek(time: number) {
    this.time = Math.max(0, Math.min(this.store.flow.length, time));
    this.engine.worker.tell('seek', this.time, ++this.seeks);
    this.frameListeners.forEach((it) => it());
  }
  onFrame = (it: () => void) => {
    this.frameListeners.add(it);
    return () => void this.frameListeners.delete(it);
  };
  onSlow = (it: () => void) => {
    this.slowListeners.add(it);
    return () => void this.slowListeners.delete(it);
  };
  onPlay = (it: () => void) => {
    this.playListeners.add(it);
    return () => void this.playListeners.delete(it);
  };

  close() {
    cancelAnimationFrame(this.request);
    removeEventListener('pointerdown', this.allow);
    removeEventListener('keydown', this.allow);
    this.unsubscribe();
    this.engine.hears = null;
    this.engine.close();
  }

  /** What a node's picture is of. An output node shows what goes into it. */
  typeOf(id: number, output = 0) {
    const nodes = byId(this.store.flow);
    const node = nodes.get(id);
    if (!node || isFold(node)) return 'any';
    if (node.kind === 'screen' || node.kind === 'record') return 'image';
    if (node.kind === 'speaker') return 'signal';
    return outputType(nodes, { node: id, output });
  }
}

const Context = createContext<Session | null>(null);
export const SessionProvider = Context.Provider;
export function useSession(): Session {
  const it = useContext(Context);
  if (!it) throw new Error('There is no session here.');
  return it;
}
/** Reads something a few times a second, and draws again only when it is different. */
export function useSlow<T>(read: (session: Session) => T): T {
  const session = useSession();
  return useSyncExternalStore(session.onSlow, () => read(session));
}
/** What is wrong with a node, if something is. */
export function useProblem(id: number): string | undefined {
  return useSlow(useCallback((it) => it.problemOf(id), [id]));
}
export function useIsPlaying() {
  const session = useSession();
  return useSyncExternalStore(session.onPlay, () => session.isPlaying);
}
