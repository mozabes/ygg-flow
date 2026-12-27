/** The engine in Node, with a GPU that only counts. Signals from the page are what a test gives. */
import { readFile } from 'node:fs/promises';
import { createHost } from '../../ygg-rattle-wasm/src/host.js';
import { spread } from '../src/flow/repeat.ts';
import { emptyFlow, forEngine, newNode, type Flow, type FlowNode, type SettingValue } from '../src/flow/types.ts';

const bytes = await readFile(new URL('../public/engine.wasm', import.meta.url));

export interface Given {
  rate: number;
  channels: number[][];
  events?: number[];
}

export async function openFake(given: (node: number, time: number, dt: number) => Given | null = () => null) {
  let memory: WebAssembly.Memory;
  let next = 1;
  const live = new Set<number>();
  const calls = new Map<string, number>();
  const problems = new Map<number, string>();
  const buffers = new Map<number, Uint8Array>();
  const spoken: number[] = [];
  const words: [number, string][] = [];
  const shapes = new Map<number, number[]>();
  const text = (at: number, size: number) => new TextDecoder().decode(new Uint8Array(memory.buffer, at, size).slice());
  const make = () => {
    live.add(next);
    return next++;
  };
  let onScene = (_numbers: number[]) => {};
  let onMesh = (_stuff: number[], _corners: number, _triangles: number) => {};
  const env: Record<string, (...args: number[]) => number | void> = {
    gpu_texture: make,
    gpu_atlas: make,
    gpu_buffer: (_kind, at, size) => {
      const it = make();
      buffers.set(it, new Uint8Array(memory.buffer, at, size).slice());
      return it;
    },
    gpu_pipeline: make,
    gpu_room: make,
    gpu_code: make,
    gpu_shade: () => 1,
    gpu_move: () => 1,
    gpu_lines: () => {},
    gpu_stamps: () => {},
    gpu_scene_shader: () => {},
    gpu_write: (it) => it,
    gpu_free: (it) => {
      if (!live.delete(it)) throw new Error(`${it} was freed twice`);
    },
    host_texture: () => 0,
    gpu_scene: (_target, at, count) => onScene([...new Float32Array(memory.buffer, at, count)]),
    gpu_scene_mesh: (corners, triangles, _count, _copies, _howMany, _image, at) =>
      onMesh([...new Float32Array(memory.buffer, at, 12)], corners, triangles),
    host_shape: (node, at, count) => {
      shapes.set(node, [...new Float32Array(memory.buffer, at, count)]);
      return 0;
    },
    host_words: (node, at, size) => {
      words.push([node, text(at, size)]);
    },
    host_signal: (node, _n, _c, time, dt, room, size) => {
      const it = given(node, time, dt);
      if (!it) return 0;
      const all = [it.channels.length, it.channels[0].length, it.rate, ...it.channels.flat(), ...(it.events ?? [])];
      if (all.length > size) return 0;
      new Float32Array(memory.buffer, room, all.length).set(all);
      return all.length;
    },
    host_speak: (_node, left, _right, count) => {
      spoken.push(...new Float32Array(memory.buffer, left, count));
    },
    host_problem: (node, at, size) => {
      problems.set(node, text(at, size));
    },
  };
  const counted = new Proxy(env, {
    get:
      (all, name: string) =>
      (...args: number[]) => {
        calls.set(name, (calls.get(name) ?? 0) + 1);
        return all[name]?.(...args) ?? 0;
      },
  });
  const host = createHost({ write: (_: number, part: Uint8Array) => process.stderr.write(part) });
  const { instance } = await WebAssembly.instantiate(bytes, { env: counted, rattle: host.rattle });
  const p = instance.exports as any;
  memory = p.memory;
  host.attach(memory);
  const app = p.start();
  const names = new Map<string, number>();
  let out = spread(emptyFlow(), names);
  const give = (data: Uint8Array) => {
    // Making room can give the memory another buffer.
    const room = p.room(app, data.length);
    new Uint8Array(memory.buffer, room, data.length).set(data);
  };
  return {
    live,
    calls,
    problems,
    buffers,
    spoken,
    words,
    shapes,
    program: p,
    app,
    give,
    /** Tells what each Render says about its view and lights, and what each of its meshes is made of. */
    scene: (view: typeof onScene, mesh: typeof onMesh = () => {}) => {
      [onScene, onMesh] = [view, mesh];
    },
    /** An output as it is outside of the Repeats around it. */
    outside: (node: number, viewer: number, output = 0) => out.outputOf({ node, output }, viewer).node,
    spread: () => out,
    setFlow: (flow: Flow) => {
      out = spread(flow, names);
      give(new TextEncoder().encode(forEngine(out.flow)));
      p.set_graph(app);
    },
    run: (wanted: number[], time: number, dt = 1 / 60) => {
      give(new Uint8Array(new Uint32Array(wanted).buffer));
      p.run(app, time, dt);
    },
    list: (node: number, output = 0): number[] => {
      const size = p.summary(app, node, output);
      return [...new Float32Array(memory.buffer, p.list_at(app), size)];
    },
    /** The last value of each channel. */
    values(node: number, output = 0) {
      const it = this.list(node, output);
      return it[0] === 1 ? it.slice(3, 3 + it[2]) : [];
    },
    names: (node: number, output = 0) => {
      const size = p.names(app, node, output);
      return text(p.text_at(app), size);
    },
    table(node: number) {
      return this.names(node)
        .split('\x1e')
        .map((row) => row.split('\x1f'));
    },
  };
}

/** A flow from kinds, settings and wires as `[from, output]`. Ids count from 1. */
export function flowOf(
  ...nodes: [
    kind: string,
    settings?: Record<string, SettingValue>,
    inputs?: ([number, number] | null)[],
    more?: Partial<FlowNode>,
  ][]
): Flow {
  const flow = emptyFlow('test');
  flow.nodes = nodes.map(([kind, settings, inputs, more], i) => {
    const it = newNode(kind, i + 1, 0, 0);
    Object.assign(it.settings, settings);
    inputs?.forEach((from, input) => {
      if (from) it.inputs[input] = { node: from[0], output: from[1] };
    });
    return Object.assign(it, more);
  });
  return flow;
}
