/** The worker's half of a session: the clock, the frames, and what is drawn where. */
import { KINDS, slotOf } from '../../nodes/catalog.ts';
import { changed, type Change } from '../flow/change.ts';
import type { Flow, From } from '../flow/types.ts';
import { Engine } from './engine.ts';
import type { Link } from './link.ts';
import type { EngineSide, Frame, PageSide, Shown, Told } from './sides.ts';
import { RATE } from './sound.ts';

interface View {
  canvas: OffscreenCanvas;
  context: GPUCanvasContext;
  /** What it should be from the next frame on. A new size empties a canvas at once. */
  size?: [number, number];
}
interface Preview extends Shown {
  id: number;
  /** The frame in which the page was last told what is in it, and if it is still busy with that. */
  told: number;
  isBusy: boolean;
}
/** How many frames `settle` makes of a second. */
const STEPS = 60;
const [HDR, BRIGHT] = ['hdr', 'bright'].map((key) => slotOf(KINDS.get('screen')!, key));

export class Runner {
  time = 0;
  isPlaying = true;
  /** While a recording runs, the frames of the page stop. */
  isPaused = false;
  isShow = false;
  private seeks = 0;
  private readonly views = new Map<number, View>();
  /** The canvases that show what Screen gets. */
  private readonly screens = new Set<number>();
  private readonly previews = new Map<number, Preview>();
  /** What the page watches, and what it was last told. */
  private readonly watched = new Map<string, number | string | undefined>();
  /** Some may be there from when it opened. */
  private hasNewProblems = true;
  /** The project once the changes that came since the last frame are in it. */
  private next: Flow | null = null;
  private isOther = false;
  /** Counts what `settle` was asked for, and is 0 while there is nothing to do. */
  private settling = 0;
  private asked = 0;
  private recording: AbortController | null = null;
  private last = performance.now();
  /** The part of a sample that the last frame left. */
  private rest = 0;
  private count = 0;
  private spent = 0;
  private since = performance.now();
  private frames = 0;
  private stats: Frame['stats'];

  private constructor(
    readonly engine: Engine,
    public flow: Flow,
    private readonly page: Link<PageSide>,
  ) {
    engine.onProblems = () => {
      this.hasNewProblems = true;
    };
    void engine.gpu.device.lost.then((it) => page.tell('lost', it.message));
    requestAnimationFrame(this.turn);
  }
  static async open(change: Change, wasm: string, base: string, page: Link<PageSide>): Promise<Runner | null> {
    const flow = changed(null, change);
    const engine = await Engine.open(flow, wasm, base, page);
    return engine && new Runner(engine, flow, page);
  }

  // ── The project ──

  /** Several changes can come between two frames, and only the last one has to be worked out. */
  take(change: Change) {
    this.next = changed(this.next ?? this.flow, change);
    this.isOther ||= change.isOther;
  }
  private catchUp() {
    const { next, isOther } = this;
    if (!next) return;
    [this.next, this.isOther] = [null, false];
    if (isOther) this.open(next);
    else {
      this.flow = next;
      this.engine.setFlow(next);
      this.hasNewProblems = true;
    }
  }
  /** Another project. */
  open(flow: Flow) {
    [this.next, this.isOther] = [null, false];
    this.flow = flow;
    this.engine.openFlow(flow);
    this.hasNewProblems = true;
  }

  // ── Frames ──

  private turn = (now: number) => {
    requestAnimationFrame(this.turn);
    const passed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const from = performance.now();
    this.catchUp();
    this.tellProblems();
    if (this.isPaused || this.settling || passed <= 0) return;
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
  private frame(dt: number) {
    const { engine, flow } = this;
    const seen = this.isShow ? [] : [...this.previews.values()].filter((it) => it.isVisible);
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
    for (const id of this.screens) {
      const { canvas, context, size } = this.views.get(id)!;
      if (size && canvas.width !== size[0]) canvas.width = size[0];
      if (size && canvas.height !== size[1]) canvas.height = size[1];
      engine.gpu.show(shown, context, peak);
    }

    this.count++;
    this.drawPreviews(seen);
    this.tellSummaries(seen);
    engine.gpu.submit();
    if (dt > 0) {
      this.time += dt;
      // The timeline goes around, and what nodes remember goes on.
      if (this.time >= flow.length) this.time %= flow.length;
    }
    this.page.tell('frame', { time: this.time, seeks: this.seeks, values: this.newValues(), stats: this.stats });
    this.stats = undefined;
  }
  /** Where the engine has what a preview shows. */
  private at(it: Shown): From {
    return this.engine.outputOf({ node: it.node, output: it.output }, it.viewer);
  }
  /** Half of the pictures in each frame. */
  private drawPreviews(seen: Preview[]) {
    const { engine } = this;
    seen.forEach((it, i) => {
      const view = it.view === undefined ? undefined : this.views.get(it.view);
      if (!view || (this.count + i) % 2) return;
      const { node, output } = this.at(it);
      const { camera } = it;
      const picture = camera
        ? engine.smallView(node, camera.around, camera.above, camera.distance)
        : it.isShape
          ? engine.smallView(node)
          : engine.image(node, output);
      engine.gpu.show(picture, view.context);
    });
  }
  /** Those that the page hasn't drawn yet wait, so with very many of them, each one is told less often. */
  private tellSummaries(seen: Preview[]) {
    const all: Told[] = [];
    for (const it of seen) {
      if (!it.isTold || it.isBusy || this.count - it.told < 5) continue;
      Object.assign(it, { told: this.count, isBusy: true });
      const { node, output } = this.at(it);
      const summary = this.engine.summary(node, output);
      const hasNames = summary.type === 'table' || (summary.type === 'signal' && summary.count <= 8);
      all.push([it.id, summary, it.isNamed && hasNames ? this.engine.names(node, output) : undefined]);
    }
    if (all.length) this.page.tell('summaries', all);
  }
  private newValues(): Frame['values'] {
    const values: Frame['values'] = [];
    for (const [key, before] of this.watched) {
      const [what, ...numbers] = key.split(' ');
      // Names are texts, and change seldom.
      if (what === 'names' && before !== undefined && this.count % 10) continue;
      const [node, which] = numbers.map(Number);
      const now = this.engine[what as 'names' | 'setting' | 'recall'](node, which);
      if (Object.is(now, before)) continue;
      this.watched.set(key, now);
      values.push([key, now]);
    }
    return values;
  }
  private tellProblems() {
    if (!this.hasNewProblems) return;
    this.hasNewProblems = false;
    const all = this.flow.nodes.flatMap(({ id }): [number, string][] => {
      const text = this.engine.problemOf(id);
      return text ? [[id, text]] : [];
    });
    this.page.tell('problems', all);
  }

  /**
   * Starts the project over and runs its first seconds at once, in even steps and without the mouse, so that it always
   * comes to the same picture. It only moves on after the page has shown that. If something later has taken its place,
   * the page doesn't hear of it.
   */
  private async settle(seconds: number, ticket: number) {
    this.catchUp();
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
      // Its very first picture, before the clock starts.
      if (!frames) {
        still();
        this.frame(0);
      }
      for (let i = 0; i < frames; i++) {
        await sources.prepare(this.time);
        await gpu.settled();
        // Not more at a time than the graphics card can do.
        if (i % 4 === 0) await gpu.device.queue.onSubmittedWorkDone();
        if (mine !== this.settling) return;
        still();
        this.frame(1 / STEPS);
      }
      await gpu.device.queue.onSubmittedWorkDone();
      if (mine !== this.settling) return;
      // The canvas shows it with the next frame.
      await new Promise(requestAnimationFrame);
      await this.page.ask('settled', ticket);
    } finally {
      if (mine === this.settling) {
        this.settling = 0;
        sound.captured = null;
        [mouse.x, mouse.y] = [x, y];
      }
    }
  }

  private async record(id: number) {
    this.catchUp();
    this.recording = new AbortController();
    const tell = (share: number) => this.page.tell('recorded', share);
    try {
      const node = this.flow.nodes.find((it) => it.id === id);
      if (!node) throw new Error('That node is gone.');
      // It is large, and most people only look.
      const { record } = await import('./record.ts');
      return await record(this.engine, this.flow, node, tell, this.recording.signal);
    } finally {
      this.recording = null;
    }
  }
  private async picture() {
    const { engine, flow } = this;
    const screen = flow.nodes.find((it) => it.kind === 'screen');
    if (!screen) throw new Error('Add a Screen node first.');
    const canvas = new OffscreenCanvas(flow.width, flow.height);
    engine.gpu.show(engine.imageInto(screen.id), engine.gpu.openCanvas(canvas));
    engine.gpu.submit();
    return canvas.convertToBlob();
  }

  /** What the page can ask for, once it is open. */
  readonly side: Omit<EngineSide, 'open'> = {
    flow: (change) => this.take(change),
    play: (isPlaying) => {
      this.isPlaying = isPlaying;
      if (!isPlaying) this.engine.sound.hush();
    },
    seek: (time, seeks) => {
      [this.time, this.seeks] = [time, seeks];
      this.engine.sound.hush();
    },
    pause: (isPaused) => {
      this.isPaused = isPaused;
    },
    show: (isShow) => {
      this.isShow = isShow;
    },
    hush: () => this.engine.sound.hush(),
    settle: (seconds, ticket) => this.settle(seconds, ticket),
    record: (node) => this.record(node),
    stopRecording: () => this.recording?.abort(),
    picture: () => this.picture(),

    view: (id, canvas) => void this.views.set(id, { canvas, context: this.engine.gpu.openCanvas(canvas) }),
    resize: (id, width, height) => {
      const view = this.views.get(id);
      if (view) view.size = [Math.floor(width), Math.floor(height)];
    },
    closeView: (id) => {
      this.screens.delete(id);
      this.views.get(id)?.context.unconfigure();
      this.views.delete(id);
    },
    screen: (id, isWide) => {
      if (isWide === null) return void this.screens.delete(id);
      this.engine.gpu.configure(this.views.get(id)!.context, isWide);
      this.screens.add(id);
    },
    preview: (id, it) => {
      if (!it) return void this.previews.delete(id);
      const before = this.previews.get(id) ?? { id, told: 0, isBusy: false };
      this.previews.set(id, Object.assign(before, it) as Preview);
    },
    took: (previews) => {
      for (const id of previews) {
        const it = this.previews.get(id);
        if (it) it.isBusy = false;
      }
    },
    watch: (key, isOn) => {
      if (isOn) this.watched.set(key, undefined);
      else this.watched.delete(key);
    },

    point: (x, y) => void Object.assign(this.engine.sources.inputs.mouse, { x, y }),
    press: (isDown) => {
      const { mouse } = this.engine.sources.inputs;
      mouse.isDown = isDown;
      if (isDown) mouse.presses++;
    },
    key: (name, isDown, isNew) => {
      const { keys, pressed } = this.engine.sources.inputs;
      if (isDown && isNew) pressed.push(name);
      if (isDown) keys.add(name);
      else keys.delete(name);
    },
    letGoOfKeys: () => this.engine.sources.inputs.keys.clear(),
    hold: (node, isHeld) => {
      const { held } = this.engine.sources.inputs.buttons;
      if (isHeld) held.add(node);
      else held.delete(node);
    },
    pressButton: (node) => void this.engine.sources.inputs.buttons.presses.push(node),
    pickScene: (node, scene) => void this.engine.sources.inputs.scenes.push([node, scene]),
    midi: (message) => this.engine.sources.takeMidi(message),
    pads: (all) => {
      this.engine.sources.inputs.pads = all;
    },

    hears: (isAllowed) => {
      this.engine.sound.isAllowed = isAllowed;
    },
    tab: (node, tab, sound) => {
      this.catchUp();
      this.engine.sources.takeTab(node, tab, sound);
    },
    noTab: (node, problem) => this.engine.sources.endTab(node, problem),
    window: (node, film) => {
      this.catchUp();
      this.engine.sources.takeWindow(node, film);
    },
    still: (film, it) => this.engine.sources.takeStill(film, it),
  };
}
