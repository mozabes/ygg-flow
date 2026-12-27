/** Short ways to say what the graphics card's objects are made of. */

type Bound = Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>;
/** A pass's numbers take one or more places of this many bytes. */
export const SLOT = 256;

/** What a shader can read, in the order of its bindings. */
export const numbers = (slots = 1): Bound => ({ buffer: { hasDynamicOffset: true, minBindingSize: SLOT * slots } });
export const list = (type: GPUBufferBindingType = 'read-only-storage'): Bound => ({ buffer: { type } });
export const image = (sampleType?: GPUTextureSampleType): Bound => ({ texture: { sampleType } });
export const sampler = (type?: GPUSamplerBindingType): Bound => ({ sampler: { type } });

/** Each binding is seen by all of these stages, unless it says otherwise. */
export function layoutOf(device: GPUDevice, visibility: number, all: Bound[]): GPUBindGroupLayout {
  return device.createBindGroupLayout({ entries: all.map((it, binding) => ({ binding, visibility, ...it })) });
}

/** A buffer of vertices or, with `isEach`, of things that each get all vertices. */
export function vertices(first: number, formats: GPUVertexFormat[], isEach: boolean): GPUVertexBufferLayout {
  let arrayStride = 0;
  const attributes = formats.map((format, i) => {
    const it = { shaderLocation: first + i, offset: arrayStride, format };
    arrayStride += Number(format.slice(-1)) * 4;
    return it;
  });
  return { arrayStride, stepMode: isEach ? 'instance' : 'vertex', attributes };
}

/** How a new color and the one below it become one. Alpha does the same. */
export const blended = (it: GPUBlendComponent): GPUBlendState => ({ color: it, alpha: it });
export const ADDS = blended({ srcFactor: 'one', dstFactor: 'one' });
export const OVER = blended({ srcFactor: 'one', dstFactor: 'one-minus-src-alpha' });
export const MOST = blended({ operation: 'max', srcFactor: 'one', dstFactor: 'one' });
