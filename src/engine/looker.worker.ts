/**
 * Finds hands, bodies and people in pictures, with Google's MediaPipe, on this computer. The library would report how
 * it is used to Google. Here it can only load what comes with the app.
 */
import loader from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.js?url';
import binary from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm?url';

export type LookKind = 'hands' | 'body' | 'people';
/**
 * Places as parts of the picture, three numbers each, and what goes with each hand: how open it is and how near thumb
 * and finger are.
 */
export type Seen = { places: number[][]; hands: [open: number, pinch: number][] } | { mask: ImageBitmap };
export type Answer = { ready: true } | { problem: string } | { seen: Seen };

const isOurs = (url: string) => {
  const it = new URL(url, self.location.href);
  return it.origin === self.location.origin || it.protocol === 'blob:' || it.protocol === 'data:';
};
const load = self.fetch.bind(self);
const open = XMLHttpRequest.prototype.open;
self.fetch = (input, options) =>
  isOurs(input instanceof Request ? input.url : String(input))
    ? load(input, options)
    : Promise.reject(new TypeError('Nothing leaves this computer.'));
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...it: any[]) {
  if (!isOurs(String(it[1]))) throw new TypeError('Nothing leaves this computer.');
  return (open as any).apply(this, it);
} as typeof open;
(self as any).import = (url: string) => import(/* @vite-ignore */ url);

const say = (it: Answer, give: Transferable[] = []) => (self as unknown as Worker).postMessage(it, give);
const share = (x: number, low: number, high: number) => Math.min(1, Math.max(0, (x - low) / (high - low)));

type Look = (picture: ImageBitmap, time: number) => Seen | Promise<Seen>;

async function start(kind: LookKind, count: number, model: string): Promise<Look> {
  // It asks for the net only once the lines above are in place.
  const { HandLandmarker, PoseLandmarker, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const files = {
    wasmLoaderPath: new URL(loader, self.location.href).href,
    wasmBinaryPath: new URL(binary, self.location.href).href,
  };
  const make = async <T>(create: (delegate: 'GPU' | 'CPU') => Promise<T>) => create('GPU').catch(() => create('CPU'));
  if (kind === 'hands') {
    const it = await make((delegate) =>
      HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: 'VIDEO',
        numHands: count,
      }),
    );
    return (picture, time) => {
      const { landmarks, worldLandmarks } = it.detectForVideo(picture, time);
      return {
        places: landmarks.map((hand) => hand.flatMap(({ x, y, z }) => [x, y, z])),
        // In meters, so that it is the same from every side.
        hands: worldLandmarks.map((hand) => {
          const far = (a: number, b: number) =>
            Math.hypot(hand[a].x - hand[b].x, hand[a].y - hand[b].y, hand[a].z - hand[b].z);
          const palm = far(0, 9) || 1;
          return [
            share([8, 12, 16, 20].reduce((n, tip) => n + far(0, tip), 0) / 4 / palm, 0.95, 1.7),
            1 - share(far(4, 8) / palm, 0.2, 0.9),
          ];
        }),
      };
    };
  }
  if (kind === 'body') {
    const it = await make((delegate) =>
      PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      }),
    );
    return (picture, time) => {
      const { landmarks } = it.detectForVideo(picture, time);
      return { places: landmarks.map((body) => body.flatMap(({ x, y, z }) => [x, y, z])), hands: [] };
    };
  }
  const it = await make((delegate) =>
    ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    }),
  );
  return async (picture, time) => {
    const { confidenceMasks } = it.segmentForVideo(picture, time);
    const mask = confidenceMasks!.at(-1)!;
    const all = mask.getAsFloat32Array();
    const pixels = new ImageData(mask.width, mask.height);
    all.forEach((x, i) => {
      pixels.data.fill(x * 255, i * 4, i * 4 + 3);
      pixels.data[i * 4 + 3] = 255;
    });
    confidenceMasks!.forEach((one) => one.close());
    return { mask: await createImageBitmap(pixels) };
  };
}

let look: Look | undefined;
self.onmessage = async ({
  data,
}: MessageEvent<{ kind: LookKind; count: number; model: string } | { picture: ImageBitmap; time: number }>) => {
  try {
    if ('kind' in data) {
      look = await start(data.kind, data.count, data.model);
      return say({ ready: true });
    }
    const seen = await look!(data.picture, data.time);
    data.picture.close();
    say({ seen }, 'mask' in seen ? [seen.mask] : []);
  } catch (error) {
    say({ problem: error instanceof Error ? error.message : String(error) });
  }
};
