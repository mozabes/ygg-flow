import { createHost } from '../../vendor/rattle-host.js';
import { forEngine, type Flow, type From } from '../flow/types.ts';
import { spread, type Spread } from '../flow/repeat.ts';
import { Gpu } from './gpu/gpu.ts';
import { importsOf, type Memory } from './gpu/imports.ts';
import type { Link } from './link.ts';
import type { PageSide } from './sides.ts';
import { Sound } from './sound.ts';
import { Sources } from './sources/sources.ts';

/** What `engine/src/main.rt` exports. Pointers and sizes are plain numbers here. */
interface Program {
  memory: WebAssembly.Memory;
  start(): number;
  room(app: number, bytes: number): number;
  set_graph(app: number): void;
  restart(app: number): void;
  run(app: number, time: number, dt: number): void;
  image(app: number, node: number, output: number): number;
  image_into(app: number, node: number): number;
  small_view(app: number, node: number, around: number, above: number, distance: number): number;
  summary(app: number, node: number, output: number): number;
  list_at(app: number): number;
  names(app: number, node: number, output: number): number;
  text_at(app: number): number;
  setting(app: number, node: number, slot: number): number;
  recall(app: number, node: number, which: number): number;
  take_table(app: number, node: number): void;
  take_drawing(app: number, node: number): void;
  take_model(app: number, node: number, corners: number): void;
  take_pixels(app: number, node: number, columns: number, rows: number): void;
  take_points(app: number, node: number): void;
}

export type Summary =
  | { type: 'nothing' }
  | { type: 'signal'; count: number; last: number[]; lines: number[][] }
  | { type: 'event'; count: number; strength: number }
  | { type: 'image' }
  | { type: 'shape'; count: number }
  | { type: 'points'; count: number }
  | { type: 'mesh'; triangles: number; copies: number }
  | { type: 'table'; rows: number; columns: number };

/** The engine: the wasm, and all that it needs from the browser. It runs in a worker. */
export class Engine {
  readonly problems = new Map<number, string>();
  onProblems = () => {};
  /** The project with its Repeats written out, which is what runs. */
  private spread!: Spread;
  private ids = new Map<string, number>();

  private constructor(
    readonly gpu: Gpu,
    readonly sound: Sound,
    readonly sources: Sources,
    private program: Program,
    private app: number,
  ) {}

  static async open(flow: Flow, wasm: string, base: string, page: Link<PageSide>): Promise<Engine | null> {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    let engine: Engine | null = null;
    const problem = (node: number, text: string) => {
      if (!engine || (engine.problems.get(node) ?? '') === text) return;
      if (text) engine.problems.set(node, text);
      else engine.problems.delete(node);
      engine.onProblems();
    };
    const gpu = new Gpu(
      device,
      problem,
      (node, pixels, columns, rows) => engine?.given(pixels, (p, app) => p.take_pixels(app, node, columns, rows)),
      (node, points) => engine?.given(points, (p, app) => p.take_points(app, node)),
    );
    const sound = new Sound(page, problem);
    const sources = new Sources(
      flow,
      gpu,
      sound,
      page,
      base,
      {
        table: (node, text) => engine?.given(new TextEncoder().encode(text), (p, app) => p.take_table(app, node)),
        drawing: (node, text) => engine?.given(new TextEncoder().encode(text), (p, app) => p.take_drawing(app, node)),
        model: (node, corners, indices) => {
          const all = new Uint8Array(corners.byteLength + indices.byteLength);
          all.set(new Uint8Array(corners.buffer));
          all.set(new Uint8Array(indices.buffer), corners.byteLength);
          engine?.given(all, (p, app) => p.take_model(app, node, corners.length / 8));
        },
      },
      problem,
    );

    let memory: WebAssembly.Memory;
    // Wasm's memory is a new buffer each time it grows, so this looks it up each time.
    const at: Memory = {
      bytes: (from, size) => new Uint8Array(memory.buffer as ArrayBuffer, from, size),
      floats: (from, count) => new Float32Array(memory.buffer as ArrayBuffer, from, count),
    };
    const host = createHost({
      write: (_: number, part: Uint8Array) => console.error(new TextDecoder().decode(part).trimEnd()),
    });
    const env = {
      ...importsOf(gpu, at),
      host_texture: (node: number, from: number, count: number, time: number, picture: number) =>
        sources.texture(node, at.floats(from, count).slice(), time, picture),
      host_shape: (node: number, from: number, count: number, isSmall: number) =>
        sources.shapes.draw(node, at.floats(from, count).slice(), !!isSmall),
      host_words: (node: number, from: number, size: number) =>
        sources.takeWords(node, new TextDecoder().decode(at.bytes(from, size).slice())),
      host_signal: (node: number, from: number, count: number, time: number, dt: number, room: number, size: number) =>
        sources.signal(node, at.floats(from, count).slice(), time, dt, at.floats(room, size)),
      host_speak: (node: number, left: number, right: number, count: number, volume: number) => {
        // Record only has sound for its video. Speaker is for the ears.
        if (sound.captured || !sources.isRecord(node))
          sound.speak(node, at.floats(left, count).slice(), at.floats(right, count).slice(), volume);
      },
      host_problem: (node: number, from: number, size: number) =>
        problem(node, new TextDecoder().decode(at.bytes(from, size).slice())),
    };
    const { instance } = await WebAssembly.instantiateStreaming(fetch(new URL(wasm, base)), {
      env,
      rattle: host.rattle,
    });
    const program = instance.exports as unknown as Program;
    memory = program.memory;
    host.attach(memory);
    engine = new Engine(gpu, sound, sources, program, program.start());
    engine.setFlow(flow);
    return engine;
  }

  private given(bytes: Uint8Array, call: (program: Program, app: number) => void) {
    const room = this.program.room(this.app, bytes.length);
    new Uint8Array(this.program.memory.buffer, room, bytes.length).set(bytes);
    call(this.program, this.app);
  }

  /** Another project. Its nodes have the same ids as those of the one before, so all of that has to go first. */
  openFlow(project: Flow) {
    this.setFlow({ ...project, nodes: [] });
    this.ids.clear();
    this.gpu.forget();
    this.restart();
    this.setFlow(project);
  }
  /** The open project after a change. Nodes that stay keep what they remember. */
  setFlow(project: Flow) {
    this.spread = spread(project, this.ids);
    const { flow } = this.spread;
    this.given(new TextEncoder().encode(forEngine(flow)), (p, app) => p.set_graph(app));
    this.sources.setFlow(flow);
    const ids = new Set(flow.nodes.map((it) => it.id));
    for (const id of this.problems.keys()) if (!ids.has(id)) this.problems.delete(id);
  }
  /** An output as a node or a group outside of a Repeat gets it: all copies together. */
  outputOf(from: From, viewer: number): From {
    return this.spread.outputOf(from, viewer);
  }
  copiesOf(node: number): number[] {
    return this.spread.copies.get(node) ?? [];
  }
  /** What is wrong with a node, or with one of its copies in a Repeat. */
  problemOf(node: number): string | undefined {
    return [node, ...this.copiesOf(node)].map((id) => this.problems.get(id)).find((it) => it);
  }
  restart() {
    this.program.restart(this.app);
    this.sources.restart();
  }
  /** Runs these nodes and all that they need. It isn't sent to the GPU before `gpu.submit`. */
  run(wanted: number[], time: number, dt: number) {
    this.gpu.time = time;
    this.given(new Uint8Array(new Uint32Array(wanted).buffer), (p, app) => p.run(app, time, dt));

    this.sources.endFrame();
  }

  image(node: number, output = 0) {
    return this.program.image(this.app, node, output);
  }
  imageInto(node: number) {
    return this.program.image_into(this.app, node);
  }
  /** Points or a mesh from this side, or a shape. */
  smallView(node: number, around = 0, above = 0, distance = 1) {
    return this.program.small_view(this.app, node, around, above, distance);
  }
  setting(node: number, slot: number) {
    return this.program.setting(this.app, node, slot);
  }
  recall(node: number, which: number) {
    return this.program.recall(this.app, node, which);
  }
  names(node: number, output = 0): string {
    const size = this.program.names(this.app, node, output);
    return new TextDecoder().decode(new Uint8Array(this.program.memory.buffer, this.program.text_at(this.app), size));
  }
  summary(node: number, output = 0): Summary {
    const size = this.program.summary(this.app, node, output);
    const list = new Float32Array(this.program.memory.buffer, this.program.list_at(this.app), size);
    switch (list[0]) {
      case 1: {
        const shown = list[2];
        const lines: number[][] = [];
        for (let at = 3 + shown; at < size; at += 1 + list[at])
          lines.push([...list.subarray(at + 1, at + 1 + list[at])]);
        return { type: 'signal', count: list[1], last: [...list.subarray(3, 3 + shown)], lines };
      }
      case 2:
        return { type: 'event', count: list[1], strength: list[2] };
      case 3:
        return { type: 'image' };
      case 4:
        return { type: 'points', count: list[1] };
      case 5:
        return { type: 'mesh', triangles: list[1], copies: list[2] };
      case 6:
        return { type: 'table', rows: list[1], columns: list[2] };
      case 7:
        return { type: 'shape', count: list[1] };
      default:
        return { type: 'nothing' };
    }
  }
}
