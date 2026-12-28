/** Everything that nodes get from outside: files, cameras, sound, keys and words. */
import type { Flow, FlowNode } from '../../flow/types.ts';
import type { Gpu } from '../gpu/gpu.ts';
import type { Link } from '../link.ts';
import { Looker } from '../looker.ts';
import type { LookKind } from '../looker.worker.ts';
import { readModel } from '../model.ts';
import { Shapes } from '../shapes.ts';
import type { PageSide, Still } from '../sides.ts';
import type { Sound } from '../sound.ts';
import { Controls, type Write } from './controls.ts';
import { Films } from './films.ts';
import { Keeper, type Thing } from './keeper.ts';
import { Pictures } from './pictures.ts';
import { Sounds } from './sounds.ts';
import { tableText } from './text.ts';

type Looked = { looker: Looker };

export class Sources {
  private nodes = new Map<number, FlowNode>();
  readonly keeper: Keeper;
  readonly shapes: Shapes;
  private readonly pictures: Pictures;
  private readonly films: Films;
  private readonly sounds: Sounds;
  private readonly controls: Controls;

  constructor(
    flow: Flow,
    gpu: Gpu,
    private readonly sound: Sound,
    page: Link<PageSide>,
    base: string,
    private readonly give: {
      table(node: number, text: string): void;
      model(node: number, corners: Float32Array, indices: Uint32Array): void;
      drawing(node: number, text: string): void;
    },
    onProblem: (node: number, text: string) => void,
  ) {
    this.keeper = new Keeper(flow, gpu, page, base, onProblem);
    this.pictures = new Pictures(this.keeper, give.drawing);
    this.films = new Films(this.keeper);
    this.sounds = new Sounds(this.keeper, sound);
    this.controls = new Controls(this.keeper);
    this.shapes = new Shapes(gpu, [flow.width, flow.height], (job) =>
      this.keeper.wait(job.catch((error) => console.error(error))),
    );
  }
  get flow() {
    return this.keeper.flow;
  }
  get inputs() {
    return this.controls.inputs;
  }
  set isRecording(it: boolean) {
    this.keeper.isRecording = it;
  }
  set isPlaying(it: boolean) {
    this.keeper.isPlaying = it;
  }

  setFlow(flow: Flow) {
    const { keeper } = this;
    const isSameSize = flow.width === this.flow.width && flow.height === this.flow.height;
    keeper.flow = flow;
    this.nodes = new Map(flow.nodes.map((it) => [it.id, it]));
    const ids = new Set(this.nodes.keys());
    for (const [id, it] of keeper.kept) if (!ids.has(id) || (!isSameSize && !it.isSound)) keeper.forget(id);
    this.shapes.setSize(flow.width, flow.height, ids);
    this.pictures.setCharts(new Set(flow.nodes.filter((it) => it.kind === 'chart').map((it) => it.id)));
    this.sound.hush(ids);
    if (!flow.nodes.some((it) => it.kind === 'microphone')) this.sound.deafen();
    flow.nodes.forEach((it) => this.load(it));
  }

  // ── What the engine gets once, and then keeps ──

  private load(node: FlowNode) {
    const { id, settings } = node;
    /** Gives it to the engine, unless its node went in the meantime. */
    const once = (read: (file: Blob) => Promise<() => void>) =>
      this.keeper.fromFile(node, async (file, it) => {
        const give = await read(file);
        if (!it.isGone) give();
      });
    if (node.kind === 'model')
      once(async (file) => {
        const { corners, indices } = await readModel(file);
        return () => this.give.model(id, corners, indices);
      });
    else if (node.kind === 'svg')
      once(async (file) => {
        const drawing = await this.keeper.page.ask('svg', await file.text());
        return () => this.give.drawing(id, drawing);
      });
    else if (node.kind === 'table' && settings.from === 1)
      once(async (file) => {
        const table = tableText(await file.text());
        return () => this.give.table(id, table);
      });
    else if (node.kind === 'table' && settings.from === 2 && settings.url) this.loadSite(node);
  }
  /** A table from a site, again and again if its node wants that. */
  private loadSite(node: FlowNode) {
    const { url: address, refresh } = node.settings;
    const it = this.keeper.of<{ timer: ReturnType<typeof setInterval> }>(node, `${address} ${refresh}`);
    const get = async () => {
      const url = new URL(String(address), this.keeper.base);
      if (!/^https?:$/.test(url.protocol)) throw new Error('The address has to start with http.');
      const answer = await fetch(url, { credentials: 'omit' }).catch(() => {
        throw new Error('It couldn’t be loaded. The site may not let other pages read it.');
      });
      if (!answer.ok) throw new Error(`The site answered ${answer.status}.`);
      const table = tableText(await answer.text());
      if (!it.isGone) this.give.table(node.id, table);
    };
    this.keeper.start(node.id, it, get);
    if (it.timer || !(Number(refresh) > 0)) return;
    const again = () =>
      get().catch((error) => {
        if (!it.isGone) this.keeper.onProblem(node.id, error.message);
      });
    it.timer = setInterval(() => void again(), Math.max(1, Number(refresh)) * 1000);
    it.onEnd(() => clearInterval(it.timer));
  }

  // ── What the engine asks for in each frame ──

  /** The engine wants a picture now: `numbers` are the node's settings, and then what a signal gives it. */
  texture(id: number, numbers: Float32Array, time: number, picture: number): number {
    const node = this.nodes.get(id);
    switch (node?.kind) {
      case 'text':
        return this.pictures.words(node, numbers);
      case 'words':
        this.pictures.outlines(node, numbers);
        return 0;
      case 'chart':
        return this.pictures.chart(node, numbers, time);
      case 'picture':
        return this.pictures.picture(node, numbers);
      case 'animation':
        return this.pictures.animation(node, numbers, time, picture);
      case 'video':
        return this.films.video(node, numbers, time);
      case 'window':
        return this.films.window(node, numbers);
      case 'camera':
        return this.films.camera(node, numbers);
      case 'hands':
      case 'body':
      case 'people':
        return this.look(node, node.kind, numbers, picture);
      default:
        return 0;
    }
  }
  /** Has someone look for hands, a body or people in a picture. Gives the last mask, if that is what it makes. */
  private look(node: FlowNode, kind: LookKind, numbers: Float32Array, picture: number): number {
    const { keeper } = this;
    const count = kind === 'hands' ? numbers[0] + 1 : 1;
    const it: Thing & Partial<Looked> = keeper.of<Looked>(node, String(count));
    if (!it.looker) {
      const { width, height } = this.flow;
      const looker = new Looker(keeper.gpu, kind, count, width, height, keeper.base, (text) =>
        keeper.onProblem(node.id, text),
      );
      it.looker = looker;
      it.onEnd(() => looker.destroy());
      keeper.start(node.id, it, () => looker.ready);
    }
    const job = picture && it.looker.look(picture, keeper.isRecording);
    if (job) keeper.wait(job);
    return it.looker.mask;
  }

  /** Writes a signal and the events of this frame, as `host_signal` in `gpu.rt` says. */
  signal(id: number, numbers: Float32Array, time: number, dt: number, room: Float32Array): number {
    const write: Write = (rate, channels, events = []) => {
      const samples = channels[0]?.length ?? 0;
      const end = 3 + channels.length * samples;
      if (!samples || end + events.length > room.length) return 0;
      room.set([channels.length, samples, rate]);
      channels.forEach((it, c) => room.set(it, 3 + c * samples));
      room.set(events, end);
      return end + events.length;
    };
    const node = this.nodes.get(id);
    switch (node?.kind) {
      case 'mouse':
        return this.controls.mouse(write);
      case 'keyboard':
        return this.controls.keyboard(node, write);
      case 'button':
        return this.controls.button(node, write);
      case 'gamepad':
        return this.controls.gamepad(node, numbers, write);
      case 'clock':
        return this.controls.clock(node, write);
      case 'messages':
        return this.controls.messages(node, write);
      case 'midi':
        return this.controls.midiNotes(node, numbers, write);
      case 'scenes':
        return this.controls.scenes(node, numbers, write);
      case 'hands':
      case 'body':
      case 'people':
        return this.seen(node, numbers, dt, write);
      case 'microphone':
        return this.sounds.microphone(node, numbers, dt, write);
      case 'tabSound':
        return this.sounds.tab(node, numbers, dt, write);
      case 'audio':
        return this.sounds.audio(node, numbers, time, dt, write);
      default:
        return 0;
    }
  }
  /** What was seen in the pictures so far: where hands or a body are, or how many pictures were looked at. */
  private seen({ id, kind }: FlowNode, numbers: Float32Array, dt: number, write: Write) {
    const looker = this.keeper.find<Looked>(id)?.looker;
    if (!looker) return 0;
    if (kind === 'people') return write(0, [[looker.sent], [looker.done]]);
    const isBody = kind === 'body';
    const { channels, places } = looker.signal(dt, numbers[isBody ? 0 : 1], isBody && numbers[1] > 0.5);
    return write(
      0,
      channels.map((it) => [it]),
      places,
    );
  }

  takeWords(id: number, text: string) {
    this.pictures.takeWords(id, text);
  }
  restart() {
    this.pictures.restart();
  }
  /** After a frame, what couldn't be given to the engine while it ran. Presses belong to one frame. */
  endFrame() {
    this.pictures.handOver();
    this.controls.endFrame();
  }

  // ── What comes from the page ──

  takeStill(film: number, it: Still) {
    this.films.take(film, it);
  }
  takeWindow(id: number, film: number) {
    this.films.takeWindow(this.nodes.get(id), film);
  }
  takeTab(id: number, tab: number, sound: MessagePort) {
    this.sounds.takeTab(this.nodes.get(id), tab, sound);
  }
  endTab(id: number, problem: string) {
    this.keeper.forget(id);
    if (this.nodes.has(id)) this.keeper.onProblem(id, problem);
  }
  takeMidi(message: Uint8Array) {
    this.controls.midi.take(message);
  }

  isRecord(id: number) {
    return this.nodes.get(id)?.kind === 'record';
  }
  soundOf(id: number) {
    return this.sounds.soundOf(id);
  }

  // ── Recording ──

  loaded() {
    return this.keeper.loaded();
  }
  /** Gets all pictures ready for a frame. */
  async prepare(time: number) {
    // What Hands, Body and Cut out people saw in the frame before.
    await this.loaded();
    await this.films.prepare(
      this.flow.nodes.filter((it) => it.kind === 'video'),
      time,
    );
  }
}
