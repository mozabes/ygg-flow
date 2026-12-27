/** An OBJ file is text: places, uvs and directions, and then faces that say which of them they have. */
function readObj(text: string) {
  const lists: Record<string, number[][]> = { v: [], vt: [], vn: [] };
  const corners: number[] = [];
  const indices: number[] = [];
  const bare: number[] = [];
  const known = new Map<string, number>();
  // Counted from 1, or back from the last with a minus.
  const pick = (list: number[][], word = '') =>
    word ? list[Number(word) < 0 ? list.length + Number(word) : Number(word) - 1] : undefined;
  const add = (word: string) => {
    const [at, uv, normal] = word.split('/');
    const v = pick(lists.v, at);
    if (!v) throw new Error('This file has a face without a place.');
    const t = pick(lists.vt, uv);
    const n = pick(lists.vn, normal);
    const k = corners.length / 8;
    corners.push(v[0], v[1], v[2], n?.[0] ?? 0, n?.[1] ?? 0, n?.[2] ?? 0, t?.[0] ?? 0, 1 - (t?.[1] ?? 0));
    if (!n) bare.push(k);
    return k;
  };
  for (const line of text.replace(/\\\r?\n/g, ' ').split('\n')) {
    const [what, ...words] = line.trim().split(/\s+/);
    if (lists[what]) lists[what].push(words.map(Number));
    else if (what === 'f') {
      const all = words.map((word) => {
        // What was counted back is another corner further down.
        const key = word.includes('-') ? `${word} ${lists.v.length} ${lists.vt.length} ${lists.vn.length}` : word;
        if (!known.has(key)) known.set(key, add(word));
        return known.get(key)!;
      });
      for (let i = 2; i < all.length; i++) indices.push(all[0], all[i - 1], all[i]);
    }
  }
  if (!indices.length) throw new Error('There are no triangles in this file.');
  if (bare.length) {
    // Without directions, each corner faces the way that the faces around it do.
    const isBare = new Set(bare);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3).map((k) => corners.slice(8 * k, 8 * k + 3));
      const u = b.map((x, k) => x - a[k]);
      const v = c.map((x, k) => x - a[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const k of indices.slice(i, i + 3))
        if (isBare.has(k))
          n.forEach((x, d) => {
            corners[8 * k + 3 + d] += x;
          });
    }
    for (const k of bare) {
      const n = corners.slice(8 * k + 3, 8 * k + 6);
      const long = Math.hypot(...n) || 1;
      n.forEach((x, d) => {
        corners[8 * k + 3 + d] = x / long;
      });
    }
  }
  return { corners: new Float32Array(corners), indices: new Uint32Array(indices) };
}

/**
 * Reads an OBJ file's or a glTF file's triangles: 8 numbers for each corner (place, direction, uv) and the corners of
 * each triangle.
 */
export async function readModel(file: Blob): Promise<{ corners: Float32Array; indices: Uint32Array }> {
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  let json: any;
  let binary: ArrayBuffer | null = null;
  if (bytes.byteLength > 12 && view.getUint32(0, true) === 0x46546c67) {
    for (let at = 12; at + 8 <= bytes.byteLength;) {
      const size = view.getUint32(at, true);
      const kind = view.getUint32(at + 4, true);
      const part = bytes.slice(at + 8, at + 8 + size);
      if (kind === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(part));
      else if (kind === 0x004e4942) binary = part;
      at += 8 + size;
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*\{/.test(text)) return readObj(text);
    json = JSON.parse(text);
  }
  if (!json?.meshes) throw new Error('There is no mesh in this file.');
  if (json.extensionsRequired?.some((it: string) => /draco|meshopt/i.test(it)))
    throw new Error('This file is compressed, which isn’t supported yet.');

  const buffers: ArrayBuffer[] = await Promise.all(
    (json.buffers ?? []).map(async (it: any) => {
      if (!it.uri) return binary ?? new ArrayBuffer(0);
      if (!it.uri.startsWith('data:')) throw new Error('This file needs other files beside it. Save it as one .glb.');
      return (await fetch(it.uri)).arrayBuffer();
    }),
  );
  const PARTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const SIZES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const numbers = (index: number): number[] => {
    const it = json.accessors[index];
    const parts = PARTS[it.type];
    const size = SIZES[it.componentType];
    const from = json.bufferViews[it.bufferView];
    if (!from) return new Array(it.count * parts).fill(0);
    const data = new DataView(buffers[from.buffer]);
    const start = (from.byteOffset ?? 0) + (it.byteOffset ?? 0);
    const stride = from.byteStride ?? parts * size;
    const get = (at: number) => {
      switch (it.componentType) {
        case 5126:
          return data.getFloat32(at, true);
        case 5125:
          return data.getUint32(at, true);
        case 5123:
          return data.getUint16(at, true) / (it.normalized ? 65535 : 1);
        case 5122:
          return data.getInt16(at, true) / (it.normalized ? 32767 : 1);
        case 5121:
          return data.getUint8(at) / (it.normalized ? 255 : 1);
        default:
          return data.getInt8(at) / (it.normalized ? 127 : 1);
      }
    };
    return Array.from({ length: it.count * parts }, (_, i) =>
      get(start + Math.floor(i / parts) * stride + (i % parts) * size),
    );
  };

  const corners: number[] = [];
  const indices: number[] = [];
  const add = (mesh: any, m: DOMMatrix) => {
    const turned = DOMMatrix.fromMatrix(m).inverse();
    for (const part of mesh.primitives) {
      if ((part.mode ?? 4) !== 4) continue;
      const first = corners.length / 8;
      const at = numbers(part.attributes.POSITION);
      const normals = part.attributes.NORMAL === undefined ? null : numbers(part.attributes.NORMAL);
      const uvs = part.attributes.TEXCOORD_0 === undefined ? null : numbers(part.attributes.TEXCOORD_0);
      const count = at.length / 3;
      for (let i = 0; i < count; i++) {
        const p = m.transformPoint({ x: at[3 * i], y: at[3 * i + 1], z: at[3 * i + 2] });
        const [x, y, z] = normals ? normals.slice(3 * i, 3 * i + 3) : [0, 0, 0];
        const n = [
          turned.m11 * x + turned.m12 * y + turned.m13 * z,
          turned.m21 * x + turned.m22 * y + turned.m23 * z,
          turned.m31 * x + turned.m32 * y + turned.m33 * z,
        ];
        const long = Math.hypot(...n) || 1;
        corners.push(p.x, p.y, p.z, n[0] / long, n[1] / long, n[2] / long, uvs?.[2 * i] ?? 0, uvs?.[2 * i + 1] ?? 0);
      }
      for (const i of part.indices === undefined ? Array.from({ length: count }, (_, i) => i) : numbers(part.indices))
        indices.push(first + i);
    }
  };
  const visit = (index: number, parent: DOMMatrix, depth: number) => {
    const node = json.nodes[index];
    let m = parent;
    if (node.matrix) m = parent.multiply(new DOMMatrix(node.matrix));
    else {
      const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
      const [sx, sy, sz] = node.scale ?? [1, 1, 1];
      const [tx, ty, tz] = node.translation ?? [0, 0, 0];
      m = parent.multiply(
        new DOMMatrix([
          (1 - 2 * (y * y + z * z)) * sx,
          2 * (x * y + z * w) * sx,
          2 * (x * z - y * w) * sx,
          0,
          2 * (x * y - z * w) * sy,
          (1 - 2 * (x * x + z * z)) * sy,
          2 * (y * z + x * w) * sy,
          0,
          2 * (x * z + y * w) * sz,
          2 * (y * z - x * w) * sz,
          (1 - 2 * (x * x + y * y)) * sz,
          0,
          tx,
          ty,
          tz,
          1,
        ]),
      );
    }
    if (node.mesh !== undefined) add(json.meshes[node.mesh], m);
    if (depth < 100) for (const child of node.children ?? []) visit(child, m, depth + 1);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  if (scene?.nodes) for (const it of scene.nodes) visit(it, new DOMMatrix(), 0);
  else for (const it of json.meshes) add(it, new DOMMatrix());
  if (!indices.length) throw new Error('There are no triangles in this file.');
  return { corners: new Float32Array(corners), indices: new Uint32Array(indices) };
}
