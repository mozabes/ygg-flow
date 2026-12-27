/** What is brighter than white, for screens and videos that can show it. */

/**
 * Numbers up to 1 stay as they are. Above, they come closer and closer to `peak`, which is how many times as bright as
 * white it gets.
 */
export const BRIGHTER = `fn linear_of(it: vec3f) -> vec3f {
  return select(pow((it + 0.055) / 1.055, vec3f(2.4)), it / 12.92, it <= vec3f(0.04045)); }
fn brighter(given: vec3f, peak: f32) -> vec3f {
  let it = clamp(given, vec3f(0.0), vec3f(60.0));
  if peak <= 1.0 { return min(it, vec3f(1.0)); }
  let over = 1.0 + (peak - 1.0) * (1.0 - exp((1.0 - linear_of(it)) / (peak - 1.0)));
  return select(it, 1.055 * pow(over, vec3f(1.0 / 2.4)) - 0.055, it > vec3f(1.0));
}`;

/** White in an HDR video, in candela for each square meter, as BT.2408 has it. */
export const WHITE = 203;

/**
 * A picture as the numbers of an HDR10 video: BT.2020, PQ, 10 bits, and a color for each four pixels.
 * All of Y comes first, then U, then V, two numbers in each u32.
 */
const TO_VIDEO = `${BRIGHTER}
struct Told { width: u32, height: u32, peak: f32, spare: f32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var image_sampler: sampler;
@group(0) @binding(3) var<storage, read_write> out: array<u32>;
fn seen(x: u32, y: u32) -> vec3f {
  let uv = (vec2f(f32(x), f32(y)) + 0.5) / vec2f(f32(told.width), f32(told.height));
  let it = linear_of(brighter(textureSampleLevel(image, image_sampler, uv, 0.0).rgb, told.peak));
  let wide = vec3f(dot(it, vec3f(0.6274, 0.3293, 0.0433)), dot(it, vec3f(0.0691, 0.9195, 0.0114)),
    dot(it, vec3f(0.0164, 0.0880, 0.8956)));
  let p = pow(max(wide, vec3f(0.0)) * ${WHITE / 10000}, vec3f(0.1593017578125));
  return pow((0.8359375 + 18.8515625 * p) / (1.0 + 18.6875 * p), vec3f(78.84375));
}
fn light(c: vec3f) -> f32 { return dot(c, vec3f(0.2627, 0.6780, 0.0593)); }
fn number(i: u32) -> u32 {
  let all = told.width * told.height; let half = told.width / 2u;
  if i < all { return u32(clamp(64.0 + 876.0 * light(seen(i % told.width, i / told.width)) + 0.5, 64.0, 940.0)); }
  let k = i - all; let each = all / 4u; let at = k % each; let x = (at % half) * 2u; let y = (at / half) * 2u;
  if k >= each * 2u { return 512u; }
  let c = (seen(x, y) + seen(x + 1u, y) + seen(x, y + 1u) + seen(x + 1u, y + 1u)) * 0.25;
  let gap = select((c.r - light(c)) / 1.4746, (c.b - light(c)) / 1.8814, k < each);
  return u32(clamp(512.0 + 896.0 * gap + 0.5, 64.0, 960.0));
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.y * 65536u + id.x;
  if i >= arrayLength(&out) { return; }
  out[i] = number(i * 2u) | (number(i * 2u + 1u) << 16u);
}`;

export const COLORS = {
  primaries: 'bt2020',
  transfer: 'pq',
  matrix: 'bt2020-ncl',
  fullRange: false,
} as unknown as VideoColorSpaceInit;

/** Makes video frames out of textures. Its sizes have to be even. */
export class HdrFrames {
  private pipeline: GPUComputePipeline;
  private told: GPUBuffer;
  private out: GPUBuffer;
  private near: GPUBuffer;
  private sampler: GPUSampler;
  private bytes: number;
  constructor(
    private device: GPUDevice,
    private width: number,
    private height: number,
  ) {
    this.bytes = width * height * 3;
    this.pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: TO_VIDEO }) },
    });
    this.told = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.out = device.createBuffer({ size: this.bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.near = device.createBuffer({ size: this.bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }
  /**
   * `peak` is how many times as bright as white the brightest places get. All that draws the texture has to be
   * submitted.
   */
  async frame(texture: GPUTexture, peak: number, time: number, long: number): Promise<VideoFrame> {
    const { device, width, height } = this;
    const told = new ArrayBuffer(16);
    new Uint32Array(told).set([width, height]);
    new Float32Array(told)[2] = peak;
    device.queue.writeBuffer(this.told, 0, told);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.told } },
          { binding: 1, resource: texture.createView() },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: { buffer: this.out } },
        ],
      }),
    );
    const words = this.bytes / 4;
    pass.dispatchWorkgroups(Math.min(1024, Math.ceil(words / 64)), Math.ceil(words / 65536));
    pass.end();
    encoder.copyBufferToBuffer(this.out, 0, this.near, 0, this.bytes);
    device.queue.submit([encoder.finish()]);
    await this.near.mapAsync(GPUMapMode.READ);
    // The frame has a copy of its own.
    const it = new VideoFrame(this.near.getMappedRange(), {
      format: 'I420P10' as VideoPixelFormat,
      codedWidth: width,
      codedHeight: height,
      timestamp: Math.round(time * 1e6),
      duration: Math.round(long * 1e6),
      colorSpace: COLORS,
    });
    this.near.unmap();
    return it;
  }
  destroy() {
    for (const it of [this.told, this.out, this.near]) it.destroy();
  }
}

/** The first of the 10-bit codecs that this browser makes, or null. */
export async function hdrCodec(width: number, height: number, bitrate: number, framerate: number) {
  const high = Math.max(width, height) > 2048;
  for (const [name, codec] of [
    ['hevc', high ? 'hvc1.2.4.L156.B0' : 'hvc1.2.4.L123.B0'],
    ['av1', high ? 'av01.0.13M.10.0.110.09.16.09.0' : 'av01.0.09M.10.0.110.09.16.09.0'],
    ['vp9', high ? 'vp09.02.52.10.01.09.16.09.00' : 'vp09.02.41.10.01.09.16.09.00'],
  ] as const) {
    const config = { codec, width, height, bitrate, framerate };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { name, config };
    } catch {
      /* It doesn't know this one at all. */
    }
  }
  return null;
}

/** If the screen that a window is on shows HDR now. */
export const hdrOf = (view: Window) => view.matchMedia('(dynamic-range: high)');
