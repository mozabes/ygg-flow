import { KINDS, slotOf } from '../../nodes/catalog.ts';
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { Engine, Summary } from '../engine/engine.ts';
import { RATE } from '../engine/sound.ts';
import { isFold, outputType, type From } from '../flow/types.ts';
import { byId } from '../flow/edits.ts';
import type { Store } from '../flow/store.ts';

/** What draws one node's result. `draw` is called while it can be seen, `every` so many frames. */
export interface Preview {
  node: number;
  output: number;
  /** The node or group that shows it. Outside of a Repeat, that is all copies together. */
  viewer: number;
  canvas?: HTMLCanvasElement;
  context?: GPUCanvasContext;
  isVisible: boolean;
  isShape?: boolean;
  /** For points and meshes. */
  camera?: { around: number; above: number; distance: number };
  onSummary?: (it: Summary) => void;
  /** The frame in which `onSummary` was last called. */
  told?: number;
}
/** Charts and tables may take this many ms of a frame. With very many of them, each one is drawn less often. */
const FOR_CHARTS = 4;
/** How many frames `settle` makes of a second. */
const STEPS = 60;
const [HDR, BRIGHT] = ['hdr', 'bright'].map((key) => slotOf(KINDS.get('screen')!, key));

/** Runs the project: the clock, the frames, and what is drawn where. */
export class Session {
  time = 0;
  isPlaying = true;
  /** The canvases that show what Screen gets. */
  readonly screens = new Set<{ canvas: HTMLCanvasElement; context: GPUCanvasContext }>();
  readonly previews = new Set<Preview>();
  /** While a recording runs, the page's own frames stop. */
  isPaused = false;
  /** While only the output is seen, nothing runs for the previews. */
  isShow = false;
  stats = { frames: 0, engine: 0 };
  /** Counts what `settle` was asked for, and is 0 while there is nothing to do. */
  private settling = 0;
  private asked = 0;
  private request = 0;
  private last = performance.now();
  /** The part of a sample that the last frame left. */
  private rest = 0;
  private count = 0;
  private spent = 0;
  private since = performance.now();
  private frames = 0;
  private frameListeners = new Set<() => void>();
  private slowListeners = new Set<() => void>();
  private playListeners = new Set<() => void>();
  private unsubscribe: () => void;

  constructor(
    readonly store: Store,
    readonly engine: Engine,
  ) {
    let { flow, opened } = store;
    this.unsubscribe = store.subscribe(() => {
      if (store.flow === flow && store.opened === opened) return;
      if (store.opened === opened) engine.setFlow(store.flow);
      else engine.openFlow(store.flow);
      ({ flow, opened } = store);
      if (this.time > flow.length) this.seek(0);
    });
    this.request = requestAnimationFrame(this.turn);
    // Browsers only let sound start from a click or a key.
    addEventListener('pointerdown', this.allow);
    addEventListener('keydown', this.allow);
  }
  private allow = () => this.engine.sound.allow();

  private turn = (now: number) => {
    this.request = requestAnimationFrame(this.turn);
    const passed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.isPaused || this.settling || passed <= 0) return;
    const from = performance.now();
    // A whole number of samples, so that the sound of one frame ends where the next one starts. The rest is for the
    // next frame.
    const samples = Math.floor(passed * RATE + this.rest);
    this.rest = passed * RATE + this.rest - samples;
    this.frame(this.isPlaying ? samples / RATE : 0);
    this.spent += performance.now() - from;
    this.frames++;
    if (now - this.since > 500) {
      this.stats = { frames: Math.round((this.frames * 1000) / (now - this.since)), engine: this.spent / this.frames };
      [this.frames, this.spent, this.since] = [0, 0, now];
    }
  };

  /** Runs and draws one frame. With no `dt`, what is shown follows the settings but nothing moves on. */
  frame(dt: number) {
    const { engine, store } = this;
    const { flow } = store;
    const seen = this.isShow ? [] : [...this.previews].filter((it) => it.isVisible);
    const screen = flow.nodes.find((it) => it.kind === 'screen');
    const wanted = new Set(seen.map((it) => this.at(it).node));
    for (const it of flow.nodes) {
      if (it.kind === 'screen') wanted.add(it.id);
      if (it.kind === 'speaker') [it.id, ...engine.copiesOf(it.id)].forEach((id) => wanted.add(id));
    }
    engine.sources.isPlaying = this.isPlaying;
    engine.run([...wanted], this.time, dt);
    const shown = screen ? engine.imageInto(screen.id) : 0;
    const peak = screen && engine.setting(screen.id, HDR) > 0.5 ? engine.setting(screen.id, BRIGHT) : 1;
    for (const it of this.screens) engine.gpu.show(shown, it.context, peak);

    // Half of the pictures in each frame.
    this.count++;
    let turn = 0;
    for (const it of seen) {
      const mine = this.count + turn++;
      const { node, output } = this.at(it);
      if (it.context && mine % 2 === 0) {
        if (it.camera)
          engine.gpu.show(engine.smallView(node, it.camera.around, it.camera.above, it.camera.distance), it.context);
        else if (it.isShape) engine.gpu.show(engine.smallView(node), it.context);
        else engine.gpu.show(engine.image(node, output), it.context);
      }
    }
    const from = performance.now();
    for (const it of seen
      .filter((s) => s.onSummary && this.count - (s.told ?? 0) >= 5)
      .sort((a, b) => (a.told ?? 0) - (b.told ?? 0))) {
      it.told = this.count;
      const { node, output } = this.at(it);
      it.onSummary!(engine.summary(node, output));
      if (performance.now() - from > FOR_CHARTS) break;
    }
    engine.gpu.submit();
    if (dt > 0) {
      this.time += dt;
      // The timeline goes around, and what nodes remember goes on.
      if (this.time >= flow.length) this.time %= flow.length;
    }
    this.frameListeners.forEach((it) => it());
    if (this.count % 10 === 0) this.slowListeners.forEach((it) => it());
  }

  /**
   * Starts the project over and runs its first seconds at once, in even steps and without the mouse, so that it always
   * comes to the same picture. `show` is called once it is there, and it only moves on after what that changed is on
   * the screen. Without that call, something later has taken its place.
   */
  async settle(seconds: number, show = () => {}) {
    const mine = (this.settling = ++this.asked);
    const { sound, sources, gpu } = this.engine;
    const { mouse } = sources.inputs;
    let { x, y } = mouse;
    const still = () => {
      if (mouse.x || mouse.y) ({ x, y } = mouse);
      [mouse.x, mouse.y] = [0, 0];
    };
    // Nobody should hear it.
    sound.captured = { left: [], right: [] };
    try {
      still();
      this.frame(0);
      await Promise.all([sources.loaded(), gpu.compiled()]);
      if (mine !== this.settling) return;
      this.engine.restart();
      this.time = 0;
      const frames = Math.round(seconds * STEPS);
      for (let i = 0; i < frames; i++) {
        await sources.prepare(this.time);
        await gpu.settled();
        // Not more at a time than the graphics card can do, and the page has to stay quick.
        if (i % 4 === 0) await gpu.device.queue.onSubmittedWorkDone();
        if (mine !== this.settling) return;
        still();
        this.frame(1 / STEPS);
      }
      await gpu.device.queue.onSubmittedWorkDone();
      if (mine !== this.settling) return;
      show();
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    } finally {
      if (mine === this.settling) {
        this.settling = 0;
        sound.captured = null;
        [mouse.x, mouse.y] = [x, y];
      }
    }
  }

  pause(isPaused: boolean) {
    this.isPaused = isPaused;
  }
  show(isShow: boolean) {
    this.isShow = isShow;
  }
  play(isPlaying = !this.isPlaying) {
    this.isPlaying = isPlaying;
    this.engine.sound.allow();
    if (!isPlaying) this.engine.sound.hush();
    this.playListeners.forEach((it) => it());
  }
  seek(time: number) {
    this.time = Math.max(0, Math.min(this.store.flow.length, time));
    this.engine.sound.hush();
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
  }

  /** Where the engine has what a preview shows. */
  at(it: { node: number; output: number; viewer: number }): From {
    return this.engine.outputOf({ node: it.node, output: it.output }, it.viewer);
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
  return useSlow(useCallback((it) => it.engine.problemOf(id), [id]));
}
export function useIsPlaying() {
  const session = useSession();
  return useSyncExternalStore(session.onPlay, () => session.isPlaying);
}
