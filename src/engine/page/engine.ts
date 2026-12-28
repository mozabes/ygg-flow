/** The engine as the page has it: what runs in the worker, and what the worker needs from the page. */
import { changeOf } from '../../flow/change.ts';
import type { Flow } from '../../flow/types.ts';
import { svgAsDrawing } from '../drawings.ts';
import { hdrOf } from '../hdr.ts';
import { Link } from '../link.ts';
import type { EngineSide, Frame, PageSide, Shown, Told } from '../sides.ts';
import { PageFilms, share } from './films.ts';
import { openMidi } from './midi.ts';
import { PageSound } from './sound.ts';

/** What the worker calls as it runs. */
export interface Hears {
  frame(it: Frame): void;
  summaries(all: Told[]): void;
  problems(all: [node: number, text: string][]): void;
  settled(ticket: number): Promise<void>;
}
const NO_SOUND = 'That came without sound. Choose a tab, not a window, and turn on its sound in the same box.';

export class PageEngine {
  /** Everything that the worker does for the page. */
  readonly worker: Link<EngineSide>;
  readonly sound = new PageSound((isAllowed) => this.worker.tell('hears', isAllowed));
  readonly films = new PageFilms(() => this.worker);
  hears: Hears | null = null;
  /** If the graphics card stops. */
  onLost = (_message: string) => {};
  private flow: Flow | null = null;
  private onShare = (_share: number) => {};
  private count = 0;
  /** A canvas can only be handed over once, so this has the numbers of those that were. */
  private readonly views = new WeakMap<HTMLCanvasElement, number>();

  private constructor(private readonly thread: Worker) {
    const { sound, films } = this;
    const mine: PageSide = {
      frame: (it) => this.hears?.frame(it),
      summaries: (all) => this.hears?.summaries(all),
      problems: (all) => this.hears?.problems(all),
      settled: async (ticket) => this.hears?.settled(ticket),
      lost: (message) => this.onLost(message),
      recorded: (part) => this.onShare(part),

      decode: (node, file) => sound.decode(node, file),
      endSound: (node) => sound.endSound(node),
      svg: svgAsDrawing,
      speaker: (node, port) => sound.speaker(node, port),
      endSpeaker: (node) => sound.endSpeaker(node),
      microphone: (port) => sound.listen(port),
      deafen: () => sound.deafen(),
      endTab: (tab) => sound.endTab(tab),

      video: (film, file) => films.video(film, file),
      camera: (film) => films.camera(film),
      next: (film) => films.next(film),
      steer: (film, time, isMoving, speed) => films.steer(film, time, isMoving, speed),
      stillAt: (film, time) => films.stillAt(film, time),
      endFilm: (film) => films.end(film),

      midi: () => openMidi((message) => this.worker.tell('midi', message)),
      gamepads: () => {
        const all = navigator.getGamepads().map(
          (it) =>
            it && {
              axes: [...it.axes],
              buttons: it.buttons.map(({ pressed, value }) => ({ pressed, value })),
            },
        );
        this.worker.tell('pads', all);
      },
    };
    this.worker = new Link<EngineSide>(thread, mine);
  }

  /** Gives null in a browser without WebGPU. */
  static async open(flow: Flow, wasm: string): Promise<PageEngine | null> {
    const thread = new Worker(new URL('../engine.worker.ts', import.meta.url), { type: 'module' });
    const it = new PageEngine(thread);
    const failed = new Promise<never>((_, fail) => {
      thread.onerror = (e) => fail(new Error(e.message || 'The engine didn’t load.'));
    });
    it.flow = flow;
    try {
      const isOpen = await Promise.race([
        it.worker.ask('open', changeOf(null, flow, true), wasm, document.baseURI),
        failed,
      ]);
      thread.onerror = null;
      if (isOpen) return it;
    } catch (error) {
      it.close();
      throw error;
    }
    it.close();
    return null;
  }
  close() {
    this.thread.terminate();
    this.sound.close();
    this.films.close();
  }

  /** The project after an edit, or another one. */
  setFlow(flow: Flow, isOther: boolean) {
    if (flow === this.flow && !isOther) return;
    this.worker.tell('flow', changeOf(this.flow, flow, isOther));
    this.flow = flow;
  }

  // ── What is drawn where ──

  /** Hands a canvas over to the worker, the first time. */
  view(canvas: HTMLCanvasElement): number {
    let id = this.views.get(canvas);
    if (id === undefined) {
      this.views.set(canvas, (id = ++this.count));
      this.worker.tell('view', id, canvas.transferControlToOffscreen());
    }
    return id;
  }
  /** The page can no longer set the size of a canvas that the worker has. */
  resize(canvas: HTMLCanvasElement, width: number, height: number) {
    this.worker.tell('resize', this.view(canvas), width, height);
  }
  /** Lets go of a canvas that is no longer in its page. */
  leave(canvas: HTMLCanvasElement) {
    const id = this.views.get(canvas);
    if (id !== undefined && !canvas.isConnected) this.worker.tell('closeView', id);
  }
  /**
   * Shows the result on a canvas. It follows the monitor that its window is on, which can start or stop to show HDR.
   * Gives what ends it.
   */
  screen(canvas: HTMLCanvasElement, view: Window = window) {
    const id = this.view(canvas);
    const media = hdrOf(view);
    const set = () => this.worker.tell('screen', id, media.matches);
    set();
    media.addEventListener('change', set);
    return () => {
      media.removeEventListener('change', set);
      this.worker.tell('screen', id, null);
      this.leave(canvas);
    };
  }
  /** Adds a preview. Its `set` changes it, or with `null` takes it away. */
  preview(it: Shown) {
    const id = ++this.count;
    this.worker.tell('preview', id, it);
    return { id, set: (change: Partial<Shown> | null) => this.worker.tell('preview', id, change) };
  }

  // ── What people do ──

  /** The pointer, on a picture whose middle is at `middle` in the window, and which is `size` large there. */
  point(e: { clientX: number; clientY: number }, middle: [number, number], size: [number, number]) {
    this.worker.tell('point', ((e.clientX - middle[0]) / size[0]) * 2, ((middle[1] - e.clientY) / size[1]) * 2);
  }
  /** Asks for a tab, and listens to it. The browser only lets a click do that. */
  async chooseTab(node: number) {
    // A tab only gives its sound along with its picture, so that is kept small. With a low frame rate too, Chrome goes
    // to the tab after all.
    const stream = await share({
      video: { width: 16, height: 16 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
    });
    if (!stream) return;
    const [track] = stream.getAudioTracks();
    if (!track) {
      stream.getTracks().forEach((it) => it.stop());
      return this.worker.tell('noTab', node, NO_SOUND);
    }
    const { port1, port2 } = new MessageChannel();
    const tab = ++this.count;
    track.onended = () => {
      if (this.sound.hasTab(tab)) this.worker.tell('noTab', node, 'The tab is no longer shared.');
    };
    const isHeard = this.sound.listenToTab(tab, node, stream, port2);
    this.worker.tell('tab', node, tab, port1);
    await isHeard;
  }

  /** Makes the video of a Record node. */
  async record(node: number, onShare: (share: number) => void, signal: AbortSignal): Promise<Blob> {
    this.onShare = onShare;
    const stop = () => this.worker.tell('stopRecording');
    signal.addEventListener('abort', stop);
    try {
      return await this.worker.ask('record', node);
    } finally {
      signal.removeEventListener('abort', stop);
      this.onShare = () => {};
    }
  }
}
