/**
 * Writes the ygga file of the Living room example: a room with a television whose picture, `screen`, and whose speaker,
 * `woofer`, are left for the graph.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const LENGTH = 240;
type P = [number, number];
const fill = (color: string, opacity = 100) => ({ type: 'fill', color, opacity });
const stroke = (color: string, width: number) => ({
  type: 'stroke',
  color,
  width,
  lineCap: 'round',
  lineJoin: 'round',
});
const rect = (x: number, y: number, w: number, h: number, roundness = 0) => ({
  type: 'rect',
  position: [x + w / 2, y + h / 2],
  size: [w, h],
  roundness,
});
const disc = (x: number, y: number, r: number) => ({ type: 'ellipse', position: [x, y], size: [r * 2, r * 2] });
const path = (closed: boolean, ...points: { p: P; in?: P; out?: P }[]) => ({
  type: 'path',
  path: { closed, points: points.map(({ p, in: a = [0, 0], out = [0, 0] }) => ({ p, in: a, out })) },
});
const group = (...shapes: object[]) => ({ type: 'group', shapes });
const shape = (name: string, shapes: object[], more: object = {}) => ({ type: 'shape', name, shapes, ...more });
/** Goes one way and back, once or more often in the loop. */
const sway = (low: number, high: number, times = 1, late = 0) => ({
  keys: Array.from({ length: times * 2 + 1 }, (_, i) => ({
    t: (i * LENGTH) / (times * 2),
    v: (i + late) % 2 ? high : low,
    ease: 'easeInOut',
  })),
});

/** One plain pixel, in place of the picture that the graph gives. */
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  let crc = ~0;
  for (const b of body) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  out.writeUInt32BE(~crc >>> 0, body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(1, 0);
head.writeUInt32BE(1, 4);
head.set([8, 2, 0, 0, 0], 8);
const pixel = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', head),
  chunk('IDAT', deflateSync(Buffer.from([0, 12, 14, 28]))),
  chunk('IEND', Buffer.alloc(0)),
]).toString('base64');

const leaf = (name: string, turn: number, length: number, color: string, times: number, late: number) =>
  shape(
    name,
    [
      path(
        true,
        { p: [0, 0], out: [-length * 0.24, -length * 0.3] },
        { p: [0, -length], in: [-length * 0.2, length * 0.3], out: [length * 0.2, length * 0.3] },
        { p: [0, 0], in: [length * 0.24, -length * 0.3] },
      ),
      fill(color),
    ],
    { position: [226, 438], rotation: sway(turn - 2.2, turn + 2.2, times, late) },
  );

const SCREEN = { x: 372, y: 178, w: 464, h: 261 };
const middle = [SCREEN.x + SCREEN.w / 2, SCREEN.y + SCREEN.h / 2];
const room = {
  name: 'living room',
  width: 1280,
  height: 720,
  frameRate: 30,
  outPoint: LENGTH,
  images: [{ id: 'picture', width: SCREEN.w, height: SCREEN.h, mime: 'image/png', data: pixel }],
  layers: [
    shape('glass', [
      path(true, { p: [390, 190] }, { p: [560, 190] }, { p: [455, 427] }, { p: [390, 427] }),
      fill('#ffffff', 5),
    ]),
    { type: 'image', name: 'screen', refId: 'picture', position: [SCREEN.x, SCREEN.y] },
    shape('knobs', [
      group(disc(894, 226, 21), fill('#e8b04a')),
      group(disc(894, 288, 21), fill('#e8b04a')),
      group(rect(892, 208, 4, 18, 2), rect(892, 270, 4, 18, 2), fill('#6d4520')),
      ...[0, 1, 2, 3, 4, 5].map((i) => group(rect(872, 336 + i * 15, 44, 5, 2.5), fill('#3a2233'))),
    ]),
    shape('television', [
      group(rect(356, 162, 496, 293, 26), fill('#17101d')),
      group(rect(330, 138, 610, 341, 34), fill('#b4553f')),
      group(rect(330, 146, 610, 341, 34), fill('#853a32')),
    ]),
    shape('left antenna', [path(false, { p: [0, 0] }, { p: [-92, -104] }), stroke('#8f86a8', 5)], {
      position: [628, 142],
      rotation: sway(-1.2, 1.2),
    }),
    shape('right antenna', [path(false, { p: [0, 0] }, { p: [74, -116] }), stroke('#8f86a8', 5)], {
      position: [642, 142],
      rotation: sway(1.2, -1.2),
    }),
    shape('television legs', [
      path(false, { p: [410, 480] }, { p: [394, 506] }),
      path(false, { p: [860, 480] }, { p: [876, 506] }),
      stroke('#3a2233', 11),
    ]),

    shape('woofer cap', [disc(0, 0, 13), fill('#e8b04a')], { position: [1057, 424] }),
    shape('woofer', [group(disc(0, 0, 32), fill('#4a3350')), group(disc(0, 0, 43), fill('#2a1a2e'))], {
      position: [1057, 424],
    }),
    shape('tweeter', [group(disc(1057, 332, 9), fill('#e8b04a')), group(disc(1057, 332, 22), fill('#2a1a2e'))]),
    shape('speaker', [
      group(rect(991, 292, 132, 200, 12), fill('#a9805f')),
      group(rect(983, 284, 148, 222, 16), fill('#7a5140')),
    ]),

    leaf('leaf 1', -52, 118, '#3f7d6b', 1, 0),
    leaf('leaf 2', 50, 124, '#35705f', 1, 1),
    leaf('leaf 3', -24, 168, '#4d9079', 2, 0),
    leaf('leaf 4', 25, 160, '#458671', 2, 1),
    leaf('leaf 5', 1, 190, '#5aa188', 1, 0),
    shape('pot', [
      group(rect(176, 424, 100, 18, 6), fill('#e6ddd0')),
      group(path(true, { p: [184, 440] }, { p: [268, 440] }, { p: [254, 506] }, { p: [198, 506] }), fill('#cfc3b6')),
    ]),

    shape('sideboard', [
      ...[372, 640, 908].map((x) => group(rect(x - 34, 566, 68, 6, 3), fill('#d89a4e'))),
      group(...[128, 396, 664, 932].map((x) => rect(x, 524, 256, 96, 6)), fill('#7d4a38')),
      group(rect(112, 506, 1092, 128, 12), fill('#5d3430')),
    ]),
    shape('sideboard legs', [
      path(false, { p: [190, 632] }, { p: [172, 690] }),
      path(false, { p: [1126, 632] }, { p: [1144, 690] }),
      stroke('#3a2233', 13),
    ]),
    shape('shadow', [{ type: 'ellipse', position: [658, 690], size: [1060, 34] }, fill('#0c0813', 60)], {
      filters: [{ type: 'gaussianBlur', blurriness: 24 }],
    }),

    shape('light from the screen', [{ type: 'ellipse', position: [0, 0], size: [980, 560] }, fill('#7f7bff', 34)], {
      position: middle,
      opacity: sway(70, 100, 2),
      blendMode: 'screen',
      filters: [{ type: 'gaussianBlur', blurriness: 230 }],
    }),
    shape('window frame', [
      group(rect(1000, 72, 6, 154), rect(908, 146, 190, 6), fill('#4b3a5e')),
      group(rect(902, 66, 202, 166, 10), stroke('#4b3a5e', 12)),
    ]),
    shape('moon', [disc(1056, 112, 21), fill('#ffe9c4')]),
    shape('window', [rect(902, 66, 202, 166, 10), fill('#1b2350')]),
    shape('picture on the wall', [
      group(disc(216, 146, 30), fill('#e8804a')),
      group(rect(156, 166, 120, 50), fill('#c25a55')),
      group(rect(156, 90, 120, 126, 2), fill('#e9d6bd')),
      group(rect(146, 80, 140, 146, 6), fill('#4b3a5e')),
    ]),
    shape('floor', [group(rect(0, 634, 1280, 5), fill('#4b3a5e')), group(rect(0, 638, 1280, 82), fill('#1d1427'))]),
    shape('wall', [rect(0, 0, 1280, 720), fill('#33264a')]),
  ],
};
const out = 'build/living-room';
mkdirSync('build', { recursive: true });
writeFileSync(`${out}.ygga`, JSON.stringify(room, null, 1));
const ygga = (...args: string[]) =>
  execFileSync(process.execPath, ['../ygg-animation/bin/ygga.js', ...args], { stdio: 'inherit' });
ygga('--check', `${out}.ygga`);
ygga(`${out}.ygga`);
execFileSync('cp', [`${out}.yggab`, 'public/examples/living-room.yggab']);
if (process.argv.includes('--preview')) ygga('--preview=2', `${out}.ygga`);
