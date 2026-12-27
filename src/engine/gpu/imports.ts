/** The functions that the engine imports to draw. `engine/src/gpu.rt` has the other half of each. */
import { pointCode, shaderCode, surfaceCode } from '../code.ts';
import { PRELUDE, PRELUDE_LINES } from './filters.ts';
import { FORMAT, type Gpu } from './gpu.ts';
import type { Scene } from './scene.ts';
import { SCENE } from './sceneShader.ts';

/** The memory of the engine, which its numbers and texts are in. */
export interface Memory {
  bytes(at: number, size: number): Uint8Array<ArrayBuffer>;
  floats(at: number, count: number): Float32Array;
}

/** What a buffer is for, by the numbers that `gpu.rt` has for it. */
const usageOf = (kind: number) =>
  [
    GPUBufferUsage.VERTEX,
    GPUBufferUsage.INDEX,
    GPUBufferUsage.STORAGE,
    GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC,
  ][kind];
/** What a person's code is for, by the numbers that `gpu.rt` has for it. */
const FOR_POINTS = 2;
const FOR_MESHES = 3;

export function importsOf(gpu: Gpu, memory: Memory) {
  /** The scene that the engine is telling about. */
  let scene: Scene | null = null;
  const text = (at: number, size: number) => new TextDecoder().decode(memory.bytes(at, size).slice());
  const four = (at: number) => [...new Uint32Array(memory.bytes(at, 16).slice().buffer)];

  return {
    gpu_texture: (width: number, height: number) => gpu.makeTexture(width, height),
    gpu_atlas: (width: number, height: number) => gpu.makeTexture(width, height, 'rgba8unorm'),
    gpu_room: (kind: number, size: number) => gpu.keep(gpu.makeBuffer(usageOf(kind), size)),
    gpu_buffer: (kind: number, from: number, size: number) => {
      const number = gpu.keep(gpu.makeBuffer(usageOf(kind), size));
      gpu.write(number, memory.bytes(from, size));
      return number;
    },
    gpu_write: (number: number, from: number, size: number) => {
      gpu.write(number, memory.bytes(from, size));
      return number;
    },
    gpu_free: (number: number) => gpu.drop(number),

    gpu_pipeline: (node: number, at: number, size: number) =>
      gpu.codeOf(node, PRELUDE + text(at, size), PRELUDE_LINES, (module) => gpu.filterPipeline('', FORMAT, module)),
    gpu_code: (node: number, what: number, at: number, size: number) => {
      const written = text(at, size);
      if (what === FOR_MESHES) {
        const { code, before } = surfaceCode(`const HAS_OWN = true;\n${SCENE}`, written);
        return gpu.codeOf(node, code, before, (module) => gpu.films.surfacesOf(module));
      }
      if (what === FOR_POINTS) {
        const { code, before } = pointCode(written);
        const layout = gpu.device.createPipelineLayout({ bindGroupLayouts: [gpu.pointsLayout] });
        return gpu.codeOf(node, code, before, (module) =>
          gpu.device.createComputePipeline({ layout, compute: { module, entryPoint: 'points_main' } }),
        );
      }
      const { code, before } = shaderCode(PRELUDE, written);
      return gpu.codeOf(node, code, before, (module) => gpu.filterPipeline('', FORMAT, module, gpu.shaderLayout));
    },

    gpu_shade: (target: number, code: number, pictures: number, heard: number, at: number, count: number) =>
      Number(gpu.shade(target, code, four(pictures), heard, memory.floats(at, count))),
    gpu_move: (code: number, buffers: number, count: number, picture: number, at: number, howMany: number) =>
      Number(gpu.movePoints(code, four(buffers), count, picture, memory.floats(at, howMany))),
    gpu_filter: (target: number, pipeline: number, a: number, b: number, at: number, count: number) =>
      Number(gpu.step(target, pipeline, a, b, memory.floats(at, count))),
    gpu_lines: (target: number, pieces: number, count: number, width: number, glow: number) =>
      gpu.lines(target, pieces, count, width, glow),
    gpu_stamps: (target: number, points: number, count: number, image: number, at: number, howMany: number) =>
      gpu.stamps(target, points, count, image, memory.floats(at, howMany)),
    gpu_copy: (from: number, to: number) => gpu.copy(from, to),
    gpu_part: (from: number, to: number, x: number, y: number, width: number, height: number) =>
      gpu.put(from, to, [x, y, width, height]),
    gpu_clear: (target: number) => gpu.onto(gpu.viewOf(target)),
    gpu_read: (texture: number, node: number, columns: number, rows: number, x: number, y: number) =>
      gpu.read(texture, node, columns, rows, [x, y]),
    gpu_read_points: (number: number, node: number, count: number) => gpu.readPoints(number, node, count),

    gpu_scene: (target: number, at: number, count: number, around: number) => {
      scene = { target, numbers: memory.floats(at, count).slice(), around, meshes: [], points: null };
    },
    gpu_scene_mesh: (
      vertices: number,
      indices: number,
      count: number,
      copies: number,
      howMany: number,
      image: number,
      stuffAt: number,
      raisedBy: number,
      mirrors: number,
    ) => {
      const stuff = memory.floats(stuffAt, 16).slice();
      scene!.meshes.push({ vertices, indices, count, copies, howMany, image, stuff, raisedBy, mirrors });
    },
    gpu_scene_shader: (code: number, a: number, b: number, heard: number, at: number) => {
      scene!.meshes.at(-1)!.shaded = { code, images: [a, b], heard, numbers: memory.floats(at, 4).slice() };
    },
    gpu_scene_points: (buffer: number, count: number, adds: number) => {
      scene!.points = { buffer, count, adds: !!adds };
    },
    gpu_scene_end: () => {
      gpu.films.film(scene!);
      scene = null;
    },
  };
}
