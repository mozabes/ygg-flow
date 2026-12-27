import { Looker } from './looker.ts';
import type { LookKind } from './looker.worker.ts';
import { decode, createPlayerFromAnimation, type YggPlayer } from 'ygg-animation-rattle';
import type { Asset, Flow, FlowNode } from '../flow/types.ts';
import { createTextureChart, type TextureChart } from '@mozabes/ygg-charts';
import { chartOf, readCells, type ChartData } from './chart.ts';
import type { Font } from 'opentype.js';
import { ownFont, readFont, svgAsDrawing, wordsAsDrawing } from './drawings.ts';
import { FORMAT, type Gpu } from './gpu/gpu.ts';
import { readModel } from './model.ts';
import { Shapes } from './shapes.ts';
import { RATE, decodeSound, type Ear, type Sound } from './sound.ts';

/** What one node of the page keeps: its picture, and what that is made from. */
interface Kept {
  key: string;
  texture: number;
  canvas?: OffscreenCanvas;
  isLoading?: boolean;
  image?: ImageBitmap;
  video?: HTMLVideoElement;
  /** The video's last picture in its own size, and if there is a newer one. */
  raw?: { texture: number; width: number; height: number; isOld: boolean };
  stream?: MediaStream;
  sound?: AudioBuffer;
  /** Where the next frame of a sound starts, and how loud the last one was. */
  next?: number;
  gain?: number;
  ear?: Ear;
  chart?: TextureChart;
  font?: Font;
  looker?: Looker;
  player?: YggPlayer;
  box?: HTMLElement;
  drawn?: string;
  timer?: number;
  url?: string;
  socket?: WebSocket;
  numbers?: number[];
  count?: number;
  isGone?: boolean;
}

export function blobOf({ type, data }: Asset): Blob {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type });
}

const csv = (rows: unknown[][]) =>
  rows
    .map((row) =>
      row
        .map((it) => {
          const cell = it == null ? '' : typeof it === 'object' ? JSON.stringify(it) : String(it);
          return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
        })
        .join(','),
    )
    .join('\n');

/** JSON as CSV: a list of objects or of lists, or the first list found inside an object. */
export function tableText(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    return text;
  }
  const find = (it: any, depth = 0): any[] | null => {
    if (Array.isArray(it)) return it;
    if (it && typeof it === 'object' && depth < 5)
      for (const inner of Object.values(it)) {
        const found = find(inner, depth + 1);
        if (found) return found;
      }
    return null;
  };
  const list = find(json) ?? [json];
  if (list.every(Array.isArray)) return csv(list);
  if (list.every((it) => it && typeof it === 'object')) {
    const names = [...new Set(list.flatMap((it) => Object.keys(it)))];
    return csv([names, ...list.map((it) => names.map((name) => it[name]))]);
  }
  return csv([['value'], ...list.map((it) => [it])]);
}

export interface Inputs {
  mouse: { x: number; y: number; isDown: boolean; presses: number };
  keys: Set<string>;
  pressed: string[];
  /** By the id of a Button node. */
  buttons: { held: Set<number>; presses: number[] };
  /** Scenes that were chosen by hand: the node, and which one, from 1. */
  scenes: [node: number, scene: number][];
}

/** The numbers in a message: JSON of any shape, or words with spaces or commas between them. */
export function numbersIn(text: string): number[] {
  const all: number[] = [];
  const find = (it: unknown) => {
    if (typeof it === 'number' || typeof it === 'boolean') all.push(Number(it));
    else if (it && typeof it === 'object') Object.values(it).forEach(find);
  };
  try {
    find(JSON.parse(text));
  } catch {
    text.split(/[\s,;]+/).forEach((it) => {
      if (it && Number.isFinite(Number(it))) all.push(Number(it));
    });
  }
  return all.slice(0, 256);
}

/**
 * Asks for a window or a tab. Chrome would go to the one chosen, and a page that nobody sees stops drawing, so it is
 * told to stay.
 */
function share(options: object): Promise<MediaStream | null> {
  const Controller = (window as any).CaptureController;
  const controller = Controller && new Controller();
  controller?.setFocusBehavior?.('no-focus-change');
  return navigator.mediaDevices.getDisplayMedia({ ...options, ...(controller && { controller }) }).catch(() => null);
}

/** Everything that nodes get from the page: files, cameras, sound, keys and words. */
export class Sources {
  flow: Flow;
  readonly inputs: Inputs = {
    mouse: { x: 0, y: 0, isDown: false, presses: 0 },
    keys: new Set(),
    pressed: [],
    buttons: { held: new Set(), presses: [] },
    scenes: [],
  };
  private nodes = new Map<number, FlowNode>();
  private kept = new Map<number, Kept>();
  private loads = new Set<Promise<unknown>>();
  /** What Chart nodes show. The engine only sends a table when it is another one. */
  private charts = new Map<number, ChartData>();
  private midi = {
    asked: false,
    note: 0,
    strength: 0,
    held: new Set<number>(),
    knobs: new Map<string, number>(),
    presses: [] as { channel: number; note: number; strength: number }[],
  };
  /** Drawings that the engine gets after this frame, as it can't take them while it runs. */
  private drawings = new Map<number, string>();
  isRecording = false;
  readonly shapes: Shapes;

  constructor(
    flow: Flow,
    private gpu: Gpu,
    private sound: Sound,
    private give: {
      table(node: number, text: string): void;
      model(node: number, corners: Float32Array, indices: Uint32Array): void;
      drawing(node: number, text: string): void;
    },
    private onProblem: (node: number, text: string) => void,
  ) {
    this.flow = flow;
    this.shapes = new Shapes(gpu, [flow.width, flow.height], (job) => {
      const load = job.catch((error) => console.error(error)).finally(() => this.loads.delete(load));
      this.loads.add(load);
    });
  }

  setFlow(flow: Flow) {
    const sameSize = flow.width === this.flow.width && flow.height === this.flow.height;
    this.flow = flow;
    this.nodes = new Map(flow.nodes.map((it) => [it.id, it]));
    for (const [id, it] of this.kept) if (!this.nodes.has(id) || (!sameSize && !it.ear)) this.forget(id, it);
    this.shapes.setSize(flow.width, flow.height, new Set(this.nodes.keys()));
    for (const id of this.charts.keys()) if (this.nodes.get(id)?.kind !== 'chart') this.charts.delete(id);
    this.sound.hush(new Set(this.nodes.keys()));
    if (!flow.nodes.some((it) => it.kind === 'microphone')) this.sound.deafen();
    for (const it of flow.nodes) if (it.kind === 'table' || it.kind === 'model' || it.kind === 'svg') this.load(it);
  }

  private forget(id: number, it: Kept) {
    it.isGone = true;
    this.letGo(it);
    this.kept.delete(id);
  }
  /**
   * Stops and frees all that a node has. Something that was still loading brings more later, so this can come twice.
   */
  private letGo(it: Kept) {
    it.stream?.getTracks().forEach((track) => track.stop());
    it.video?.pause();
    it.image?.close();
    it.looker?.destroy();
    it.player?.destroy();
    it.chart?.destroy();
    it.box?.remove();
    if (it.url) URL.revokeObjectURL(it.url);
    clearInterval(it.timer);
    it.socket?.close();
    if (it.raw) this.gpu.drop(it.raw.texture);
    if (it.texture) this.gpu.drop(it.texture);
    it.stream =
      it.video =
      it.image =
      it.looker =
      it.player =
      it.chart =
      it.box =
      it.url =
      it.timer =
      it.socket =
      it.raw =
        undefined;
    it.texture = 0;
  }

  /** A node's things, made anew when what they are made from has changed. */
  private of(node: FlowNode, key: string): Kept {
    let it = this.kept.get(node.id);
    if (it && it.key !== key) {
      this.forget(node.id, it);
      it = undefined;
    }
    if (!it) {
      it = { key, texture: 0 };
      this.kept.set(node.id, it);
    }
    return it;
  }
  private start(id: number, it: Kept, job: () => Promise<unknown>) {
    if (it.isLoading !== undefined) return;
    it.isLoading = true;
    const tell = (text: string) => {
      if (!it.isGone) this.onProblem(id, text);
    };
    const load = job()
      .then(
        () => tell(''),
        (error) => tell(error instanceof Error ? error.message : String(error)),
      )
      .finally(() => {
        it.isLoading = false;
        this.loads.delete(load);
        // Its node went while this was on its way, such as while the browser asked about the camera.
        if (it.isGone) this.letGo(it);
      });
    this.loads.add(load);
  }
  /** A file by its name in the project, or by its address for the examples' own files. */
  private async file(name: string): Promise<Blob> {
    const asset = this.flow.files[name];
    if (asset) return blobOf(asset);
    if (name.startsWith('./')) {
      const answer = await fetch(name);
      if (answer.ok) return answer.blob();
    }
    throw new Error(`The file ${name} isn’t in this project.`);
  }
  /** So that the same name with another content is another file. */
  private fileKey(name: string) {
    return `${name} ${this.flow.files[name]?.data.length ?? 0}`;
  }

  // ── Tables and models, which are loaded and then stay ──

  private load(node: FlowNode) {
    const s = node.settings;
    const name = String(s.file ?? '');
    if (node.kind === 'model') {
      if (!name) return;
      const it = this.of(node, this.fileKey(name));
      return this.start(node.id, it, async () => {
        const { corners, indices } = await readModel(await this.file(name));
        if (!it.isGone) this.give.model(node.id, corners, indices);
      });
    }
    if (node.kind === 'svg') {
      if (!name) return;
      const it = this.of(node, this.fileKey(name));
      return this.start(node.id, it, async () => {
        const drawing = svgAsDrawing(await (await this.file(name)).text());
        if (!it.isGone) this.give.drawing(node.id, drawing);
      });
    }
    if (s.from === 1 && name) {
      const it = this.of(node, this.fileKey(name));
      this.start(node.id, it, async () => {
        const table = tableText(await (await this.file(name)).text());
        if (!it.isGone) this.give.table(node.id, table);
      });
    } else if (s.from === 2 && s.url) {
      const it = this.of(node, `${s.url} ${s.refresh}`);
      const get = async () => {
        const url = new URL(String(s.url), location.href);
        if (!/^https?:$/.test(url.protocol)) throw new Error('The address has to start with http.');
        const answer = await fetch(url, { credentials: 'omit' }).catch(() => {
          throw new Error('It couldn’t be loaded. The site may not let other pages read it.');
        });
        if (!answer.ok) throw new Error(`The site answered ${answer.status}.`);
        const table = tableText(await answer.text());
        if (!it.isGone) this.give.table(node.id, table);
      };
      this.start(node.id, it, get);
      if (Number(s.refresh) > 0)
        it.timer ??= window.setInterval(
          () =>
            void get().catch((error) => {
              if (!it.isGone) this.onProblem(node.id, error.message);
            }),
          Math.max(1, Number(s.refresh)) * 1000,
        );
    }
  }

  /** The words of a Chart: a table, or only the names of a signal's channels. */
  takeWords(id: number, text: string) {
    this.charts.set(id, {
      ...readCells(text),
      history: this.charts.get(id)?.history ?? [],
      count: (this.charts.get(id)?.count ?? 0) + 1,
    });
  }
  restart() {
    for (const it of this.charts.values()) it.history = [];
  }

  // ── Pictures ──

  /** The engine wants a picture now: `numbers` are the node's settings, and then what a signal gives it. */
  texture(id: number, numbers: Float32Array, time: number, picture: number): number {
    const node = this.nodes.get(id);
    if (!node) return 0;
    switch (node.kind) {
      case 'text':
        return this.words(node, numbers);
      case 'words':
        this.outlines(node, numbers);
        return 0;
      case 'chart':
        return this.chart(node, numbers, time);
      case 'picture':
        return this.picture(node, numbers);
      case 'video':
        return this.video(node, numbers, time);
      case 'window':
        return this.window(node, numbers);
      case 'camera':
        return this.camera(node, numbers);
      case 'hands':
      case 'body':
      case 'people':
        return this.look(node, node.kind, numbers, picture);
      case 'animation':
        return this.animation(node, numbers, time, picture);
      default:
        return 0;
    }
  }

  private canvas(it: Kept) {
    it.canvas ??= new OffscreenCanvas(this.flow.width, this.flow.height);
    const context = it.canvas.getContext('2d')!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, it.canvas.width, it.canvas.height);
    return context;
  }
  private send(it: Kept, source: GPUCopyExternalImageSource = it.canvas!) {
    it.texture ||= this.gpu.makeTexture(this.flow.width, this.flow.height);
    this.gpu.upload(source, it.texture);
    return it.texture;
  }
  private fit(it: Kept, source: CanvasImageSource, width: number, height: number, how: number) {
    const context = this.canvas(it);
    const { width: w, height: h } = this.flow;
    const scale = how === 0 ? Math.min(w / width, h / height) : Math.max(w / width, h / height);
    const [dw, dh] = how === 2 ? [w, h] : [width * scale, height * scale];
    context.drawImage(source, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  /** What a node says, with the numbers that it gets. */
  private textOf(node: FlowNode, decimals: number, values: number[]) {
    return String(node.settings.text).replace(/\{(\d+)\}/g, (_, n) =>
      (values[Number(n) - 1] ?? 0).toFixed(Math.max(0, Math.min(6, Math.round(decimals)))),
    );
  }

  /** Words as a shape. The engine places them, so only what changes the outlines is looked at here. */
  private outlines(node: FlowNode, [font, , spacing, align, decimals, , , , ...values]: Float32Array | number[]) {
    const file = String(node.settings.file ?? '');
    const it = this.of(node, file ? this.fileKey(file) : `${Math.round(font)}`);
    this.start(node.id, it, async () => {
      it.font = file ? await readFont(await (await this.file(file)).arrayBuffer()) : await ownFont(Math.round(font));
    });
    if (!it.font) return;
    const text = this.textOf(node, decimals, values);
    const key = [text, spacing, Math.round(align)].join('|');
    if (it.drawn === key) return;
    it.drawn = key;
    this.drawings.set(node.id, wordsAsDrawing(it.font, text, spacing, Math.round(align)));
  }
  /** After a frame. */
  handOver() {
    for (const [id, text] of this.drawings) this.give.drawing(id, text);
    this.drawings.clear();
  }

  private words(
    node: FlowNode,
    [size, weight, r, g, b, x, y, align, decimals, ...values]: Float32Array | number[],
  ): number {
    const text = this.textOf(node, decimals, values);
    const it = this.of(node, '');
    const key = [text, node.settings.font, size, weight, r, g, b, x, y, align].join('|');
    if (it.drawn === key) return it.texture;
    it.drawn = key;
    const context = this.canvas(it);
    const { width: w, height: h } = this.flow;
    const high = Math.max(1, size * h);
    context.font = `${Math.round(weight / 100) * 100} ${high}px ${String(node.settings.font) || 'sans-serif'}`;
    context.fillStyle = `rgb(${[r, g, b].map((c) => Math.round(c * 255)).join(' ')})`;
    context.textBaseline = 'middle';
    context.textAlign = (['left', 'center', 'right'] as const)[Math.round(align)] ?? 'center';
    const lines = text.split('\n');
    const across = (0.5 + x * 0.5 + (Math.round(align) - 1) * 0.46) * w;
    lines.forEach((line, i) =>
      context.fillText(line, across, (0.5 - y * 0.5) * h + (i - (lines.length - 1) / 2) * high * 1.15),
    );
    return this.send(it);
  }

  private chart(node: FlowNode, numbers: Float32Array, time: number): number {
    const data = this.charts.get(node.id);
    const it = this.of(node, '');
    this.start(node.id, it, async () => (it.chart = await createTextureChart(this.gpu.device, FORMAT)));
    if (!data || !it.chart) return 0;
    const { x, y, series } = node.settings;
    const columns = { x: String(x), y: String(y), series: String(series) };
    // A signal goes on by itself, and a table is only drawn again when something is different.
    const key = [data.count, x, y, series, data.rows.length ? '' : time, ...numbers].join('|');
    if (it.drawn === key) return it.texture;
    it.drawn = key;
    const chart = chartOf(data, numbers, columns, time, this.flow.width, this.flow.height);
    if (!chart) return 0;
    it.texture ||= this.gpu.makeTexture(this.flow.width, this.flow.height);
    it.chart.draw(this.gpu.viewOf(it.texture), chart.def, chart.props, chart.options);
    return it.texture;
  }

  private picture(node: FlowNode, [fit]: Float32Array): number {
    const name = String(node.settings.file);
    if (!name) return 0;
    const it = this.of(node, this.fileKey(name));
    this.start(node.id, it, async () => (it.image = await createImageBitmap(await this.file(name))));
    if (!it.image) return 0;
    if (it.drawn === String(fit)) return it.texture;
    it.drawn = String(fit);
    this.fit(it, it.image, it.image.width, it.image.height, fit);
    return this.send(it);
  }

  /** A picture of a video goes straight to the graphics card, and only when there is a new one. */
  private film(it: Kept, video: HTMLVideoElement, how: number, isMirrored = false) {
    const { videoWidth: width, videoHeight: height } = video;
    const { width: w, height: h } = this.flow;
    if (video.readyState < 2 || !width || !height) return it.texture;
    if (it.raw && (it.raw.width !== width || it.raw.height !== height)) {
      this.gpu.drop(it.raw.texture);
      it.raw = undefined;
    }
    if (!it.raw) {
      const raw = (it.raw = { texture: this.gpu.makeTexture(width, height, 'rgba8unorm'), width, height, isOld: true });
      const wait = () =>
        video.requestVideoFrameCallback(() => {
          raw.isOld = true;
          if (it.raw === raw) wait();
        });
      wait();
    }
    if (it.raw.isOld || this.isRecording) this.gpu.upload(video, it.raw.texture);
    it.raw.isOld = false;
    it.texture ||= this.gpu.makeTexture(w, h);
    const scale = how === 0 ? Math.min(w / width, h / height) : Math.max(w / width, h / height);
    const [across, up] = how === 2 ? [1, 1] : [(width * scale) / w, (height * scale) / h];
    this.gpu.fit(it.raw.texture, it.texture, isMirrored ? -across : across, up);
    return it.texture;
  }

  /** Where a file with this length is, at a time. */
  private place(time: number, speed: number, length: number, loops: boolean) {
    const at = time * speed;
    const whole = Math.max(length, 0.001);
    // Before the start, for what a Repeat runs later.
    return loops ? ((at % whole) + whole) % whole : Math.max(0, Math.min(at, length));
  }

  private video(node: FlowNode, [fit, speed, loop]: Float32Array, time: number): number {
    const name = String(node.settings.file);
    if (!name) return 0;
    const it = this.of(node, this.fileKey(name));
    this.start(node.id, it, async () => {
      const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
      it.url = URL.createObjectURL(await this.file(name));
      video.src = it.url;
      await new Promise((done, fail) => {
        video.oncanplay = done;
        video.onerror = () => fail(new Error('This browser can’t play that video.'));
      });
      it.video = video;
    });
    const video = it.video;
    if (!video) return 0;
    const wanted = this.place(time, speed, video.duration, loop > 0.5);
    if (!this.isRecording) {
      const isMoving = this.isPlaying && speed > 0.06 && (loop > 0.5 || time * speed < video.duration);
      if (isMoving && video.paused) void video.play().catch(() => {});
      if (!isMoving && !video.paused) video.pause();
      if (speed > 0.06) video.playbackRate = Math.min(16, speed);
      if (Math.abs(video.currentTime - wanted) > (isMoving ? 0.25 : 0.02) && !video.seeking) video.currentTime = wanted;
    }
    return this.film(it, video, fit);
  }
  isPlaying = true;

  private camera(node: FlowNode, [fit, mirror]: Float32Array): number {
    const it = this.of(node, '');
    this.start(node.id, it, async () => {
      it.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } } });
      const video = Object.assign(document.createElement('video'), {
        muted: true,
        playsInline: true,
        srcObject: it.stream,
      });
      await video.play();
      it.video = video;
    });
    return it.video ? this.film(it, it.video, fit, mirror > 0.5) : it.texture;
  }

  /** Has someone look for hands, a body or people in a picture. Gives the last mask, if that is what it makes. */
  private look(node: FlowNode, kind: LookKind, numbers: Float32Array, picture: number): number {
    const count = kind === 'hands' ? numbers[0] + 1 : 1;
    const it = this.of(node, String(count));
    if (!it.looker) {
      it.looker = new Looker(this.gpu, kind, count, this.flow.width, this.flow.height, (text) =>
        this.onProblem(node.id, text),
      );
      this.start(node.id, it, () => it.looker!.ready);
    }
    const job = picture && it.looker.look(picture, this.isRecording);
    if (job) {
      this.loads.add(job);
      void job.then(() => this.loads.delete(job));
    }
    return it.looker.mask;
  }

  private window(node: FlowNode, [fit]: Float32Array): number {
    const it = this.kept.get(node.id);
    return it?.video ? this.film(it, it.video, fit) : 0;
  }
  /** Asks which window to show. The browser only lets a click do that. */
  async chooseWindow(id: number) {
    const node = this.nodes.get(id);
    if (!node) return;
    const stream = await share({ video: { frameRate: 60 } });
    if (!stream) return;
    const old = this.kept.get(id);
    if (old) this.forget(id, old);
    const it = this.of(node, '');
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
    it.stream = stream;
    await video.play();
    it.video = video;
  }

  hearsTab(id: number) {
    return !!this.kept.get(id)?.ear;
  }
  /** Asks which tab to hear. It goes on playing as it did. */
  async chooseTab(id: number) {
    const node = this.nodes.get(id);
    if (!node) return;
    // A tab only gives its sound along with its picture, so that is kept small. With a low frame rate too, Chrome goes
    // to the tab after all.
    const wanted = {
      video: { width: 16, height: 16 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
    };
    const stream = await share(wanted);
    if (!stream) return;
    const old = this.kept.get(id);
    const [track] = stream.getAudioTracks();
    if (old) this.forget(id, old);
    if (!track) {
      stream.getTracks().forEach((it) => it.stop());
      return this.onProblem(
        id,
        'That came without sound. Choose a tab, not a window, and turn on its sound in the same box.',
      );
    }
    const it = this.of(node, '');
    it.stream = stream;
    it.ear = this.sound.ear(stream);
    track.onended = () => {
      if (it.isGone) return;
      this.forget(id, it);
      this.onProblem(id, 'The tab is no longer shared.');
    };
    this.onProblem(id, '');
  }

  private animation(node: FlowNode, [speed, loop, fit, value]: Float32Array, time: number, picture: number): number {
    const name = String(node.settings.file);
    if (!name) return 0;
    const it = this.of(node, `${this.fileKey(name)} ${Math.round(fit)}`);
    const { width, height } = this.flow;
    this.start(node.id, it, async () => {
      const animation = await decode(new Uint8Array(await (await this.file(name)).arrayBuffer()));
      const canvas = document.createElement('canvas');
      // The player measures its canvas, so it has to be in the page, where nobody sees it.
      it.box = document.createElement('div');
      it.box.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px;visibility:hidden`;
      canvas.style.cssText = `width:${width}px;height:${height}px`;
      it.box.append(canvas);
      document.body.append(it.box);
      // A project may come from anyone, and expressions are JavaScript, so they stay off.
      canvas.width = width;
      canvas.height = height;
      it.texture = this.gpu.drawInto(canvas, width, height);
      const player = createPlayerFromAnimation(canvas, animation, {
        gpuDevice: this.gpu.device as never,
        autoplay: false,
        dpr: 1,
        fit: fit > 0.5 ? 'cover' : 'contain',
        muted: true,
        expressions: false,
      });
      await player.ready;
      it.player = player;
    });
    const player = it.player as (YggPlayer & { frameRate?: number }) | undefined;
    if (!player) return 0;
    if (picture && player.imageIds.length) player.setTexture(player.imageIds[0], this.gpu.textureOf(picture));
    const info = player as unknown as { inPoint: number; outPoint: number; frameRate: number };
    const first = info.inPoint ?? 0;
    const rate = info.frameRate || 60;
    const frame = first + this.place(time, speed, (info.outPoint - first) / rate, loop > 0.5) * rate;
    const layer = String(node.settings.layer);
    if (layer && value !== undefined) {
      const property = String(node.settings.property);
      const key = `${layer} ${property} ${value.toFixed(3)}`;
      if (it.drawn !== key) {
        it.drawn = key;
        const now = player.read(layer, property);
        const isPair = now !== null && typeof now === 'object' && 'x' in now;
        // This draws too, so the frame has to be right by now.
        player.currentFrame = frame;
        player.setOverrides({ [layer]: { [property]: isPair ? [value, value] : value } });
        return it.texture;
      }
    }
    player.seek(frame);
    return it.texture;
  }

  // ── Signals ──

  /** Writes a signal and the events of this frame, as `host_signal` in `gpu.rt` says. */
  signal(id: number, numbers: Float32Array, time: number, dt: number, room: Float32Array): number {
    const node = this.nodes.get(id);
    if (!node) return 0;
    const write = (rate: number, channels: ArrayLike<number>[], events: number[] = []) => {
      const samples = channels[0]?.length ?? 0;
      if (!samples || 3 + channels.length * samples + events.length > room.length) return 0;
      room.set([channels.length, samples, rate]);
      channels.forEach((it, c) => room.set(it, 3 + c * samples));
      room.set(events, 3 + channels.length * samples);
      return 3 + channels.length * samples + events.length;
    };
    const { mouse, keys, pressed } = this.inputs;
    switch (node.kind) {
      case 'mouse':
        return write(0, [[mouse.x], [mouse.y], [mouse.isDown ? 1 : 0]], new Array(mouse.presses).fill(1));
      case 'keyboard': {
        const wanted = String(node.settings.keys)
          .split(' ')
          .filter(Boolean)
          .map((it) => it.toLowerCase());
        return write(
          0,
          wanted.map((it) => [keys.has(it) ? 1 : 0]),
          pressed.filter((it) => wanted.includes(it)).map(() => 1),
        );
      }
      case 'button':
        return write(
          0,
          [[this.inputs.buttons.held.has(id) ? 1 : 0]],
          this.inputs.buttons.presses.filter((it) => it === id).map(() => 1),
        );
      case 'gamepad': {
        const pad = navigator.getGamepads()[Math.round(numbers[0]) - 1];
        const down = pad?.buttons.filter((it) => it.pressed).length ?? 0;
        const it = this.of(node, '');
        const [x = 0, y = 0, x2 = 0, y2 = 0] = pad?.axes ?? [];
        const before = it.count ?? 0;
        it.count = down;
        return write(
          0,
          [x, -y, x2, -y2, pad?.buttons[6]?.value ?? 0, pad?.buttons[7]?.value ?? 0].map((n) => [n]),
          new Array(Math.max(0, down - before)).fill(1),
        );
      }
      case 'clock': {
        const now = new Date();
        const [h, m] = [now.getHours(), now.getMinutes()];
        const s = now.getSeconds() + now.getMilliseconds() / 1000;
        const it = this.of(node, '');
        const isNew = it.count !== undefined && it.count !== now.getSeconds();
        it.count = now.getSeconds();
        return write(0, [[h], [m], [s], [(h * 3600 + m * 60 + s) / 86400]], isNew ? [1] : []);
      }
      case 'messages': {
        const it = this.listen(node);
        const count = it.count ?? 0;
        it.count = 0;
        return write(
          0,
          (it.numbers?.length ? it.numbers : [0]).map((n) => [n]),
          new Array(Math.min(count, 64)).fill(1),
        );
      }
      case 'midi': {
        this.openMidi(id);
        const { note, strength, held, knobs, presses } = this.midi;
        const [channel, knob] = numbers.map(Math.round);
        const value = channel ? knobs.get(`${channel} ${knob}`) : knobs.get(`0 ${knob}`);
        return write(
          0,
          [[note], [strength], [held.size ? 1 : 0], [value ?? 0]],
          presses.filter((it) => !channel || it.channel === channel).map((it) => it.strength),
        );
      }
      case 'hands':
      case 'body': {
        const { channels, places } = this.kept
          .get(id)
          ?.looker?.signal(dt, numbers[node.kind === 'hands' ? 1 : 0], node.kind === 'body' && numbers[1] > 0.5) ?? {
          channels: [],
          places: [],
        };
        return write(
          0,
          channels.map((it) => [it]),
          places,
        );
      }
      case 'people': {
        const looker = this.kept.get(id)?.looker;
        return looker ? write(0, [[looker.sent], [looker.done]]) : 0;
      }
      case 'scenes': {
        const [, , , , , takesKeys, first] = numbers;
        if (first > 0) this.openMidi(id);
        const picks = this.inputs.scenes.filter(([it]) => it === id).map(([, scene]) => scene);
        if (takesKeys > 0.5) picks.push(...pressed.filter((it) => /^[1-8]$/.test(it)).map(Number));
        if (first > 0)
          picks.push(...this.midi.presses.map((it) => it.note - first + 1).filter((it) => it >= 1 && it <= 8));
        return write(0, [[picks.at(-1) ?? 0]]);
      }
      case 'microphone': {
        return write(RATE, [this.sound.listen(id, Math.max(1, Math.round(dt * RATE)), numbers[0], dt > 0)]);
      }
      case 'tabSound': {
        const ear = this.kept.get(id)?.ear;
        return ear
          ? write(RATE, [this.sound.hear(ear, id, Math.max(1, Math.round(dt * RATE)), numbers[0], dt > 0)])
          : 0;
      }
      case 'audio':
        return this.audio(node, numbers, time, dt, write);
      default:
        return 0;
    }
  }

  private audio(
    node: FlowNode,
    [gain, loop]: Float32Array,
    time: number,
    dt: number,
    write: (rate: number, channels: ArrayLike<number>[]) => number,
  ): number {
    const name = String(node.settings.file);
    if (!name) return 0;
    const it = this.of(node, this.fileKey(name));
    this.start(node.id, it, async () => (it.sound = await decodeSound(await this.file(name))));
    if (!it.sound) return 0;
    // The engine's time is rounded, by more than a sample after a while. So a frame goes on where the last one ended.
    const count = Math.max(1, Math.round(dt * RATE));
    const total = it.sound.length;
    let from = Math.round(time * RATE);
    if (it.next !== undefined && Math.abs(from - it.next) <= 16) from = it.next;
    const before = it.gain ?? gain;
    if (dt > 0) [it.next, it.gain] = [from + count, gain];
    const channels = [0, Math.min(1, it.sound.numberOfChannels - 1)].map((c) => {
      const all = it.sound!.getChannelData(c);
      const part = new Float32Array(count);
      if (dt > 0)
        for (let i = 0; i < count; i++) {
          const at = from + i;
          part[i] = (loop > 0.5 ? all[at % total] : (all[at] ?? 0)) * (before + ((gain - before) * (i + 1)) / count);
        }
      return part;
    });
    return write(RATE, channels);
  }
  isRecord(id: number) {
    return this.nodes.get(id)?.kind === 'record';
  }
  /** The whole sound of a node, for the drawing on the timeline. */
  soundOf(id: number) {
    return this.kept.get(id)?.sound;
  }

  private listen(node: FlowNode): Kept {
    const url = String(node.settings.url).trim();
    const it = this.of(node, url);
    if (!url || it.isLoading !== undefined) return it;
    it.isLoading = false;
    const open = () => {
      if (it.isGone) return;
      let socket: WebSocket;
      try {
        socket = it.socket = new WebSocket(url);
      } catch {
        return this.onProblem(node.id, 'The address has to start with ws:// or wss://.');
      }
      socket.onopen = () => this.onProblem(node.id, '');
      socket.onmessage = ({ data }) => {
        const numbers = numbersIn(String(data));
        if (numbers.length) it.numbers = numbers;
        it.count = (it.count ?? 0) + 1;
      };
      // The other program may start later, or start again.
      socket.onclose = () => {
        if (it.isGone) return;
        this.onProblem(node.id, 'Nobody answers there. It tries again.');
        setTimeout(open, 2000);
      };
    };
    open();
    return it;
  }

  private openMidi(id: number) {
    const midi = this.midi;
    if (midi.asked) return;
    midi.asked = true;
    if (!navigator.requestMIDIAccess) return this.onProblem(id, 'This browser has no MIDI.');
    navigator.requestMIDIAccess().then(
      (access) => {
        const listen = () =>
          access.inputs.forEach((input) => {
            input.onmidimessage = ({ data }) => {
              if (!data || data.length < 2) return;
              const kind = data[0] >> 4;
              const channel = (data[0] & 15) + 1;
              const [, a, b = 0] = data;
              if (kind === 9 && b > 0) {
                Object.assign(midi, { note: a, strength: b / 127 });
                midi.held.add(a);
                midi.presses.push({ channel, note: a, strength: b / 127 });
              } else if (kind === 8 || kind === 9) midi.held.delete(a);
              else if (kind === 11) {
                midi.knobs.set(`${channel} ${a}`, b / 127);
                midi.knobs.set(`0 ${a}`, b / 127);
              }
            };
          });
        access.onstatechange = listen;
        listen();
      },
      () => this.onProblem(id, 'The browser didn’t allow MIDI.'),
    );
  }

  /** Presses belong to one frame. */
  endFrame() {
    this.inputs.mouse.presses = 0;
    this.inputs.pressed.length = 0;
    this.inputs.buttons.presses.length = 0;
    this.inputs.scenes.length = 0;
    this.midi.presses.length = 0;
  }

  // ── Recording ──

  async loaded() {
    while (this.loads.size) await Promise.all(this.loads);
  }
  /** Takes each video to where it has to be for a frame. */
  async prepare(time: number) {
    // What Hands, Body and Cut out people saw in the frame before.
    await this.loaded();
    await Promise.all(
      this.flow.nodes
        .filter((it) => it.kind === 'video')
        .map(async (node) => {
          const video = this.kept.get(node.id)?.video;
          if (!video) return;
          const local = time - (node.clip?.[0] ?? 0);
          if (local < 0) return;
          video.pause();
          const wanted = this.place(local, Number(node.settings.speed), video.duration, Boolean(node.settings.loop));
          if (Math.abs(video.currentTime - wanted) < 0.001) return;
          await new Promise<void>((done) => {
            video.onseeked = () => done();
            video.currentTime = wanted;
          });
        }),
    );
  }
}
