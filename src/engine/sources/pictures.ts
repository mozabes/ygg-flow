/** Sources that draw a picture on the page: words, image files, charts and animations. */
import { createTextureChart, type TextureChart } from '@mozabes/ygg-charts';
import type { Font } from 'opentype.js';
import { createPlayerFromAnimation, decode, type YggPlayer } from 'ygg-animation-rattle';
import type { FlowNode } from '../../flow/types.ts';
import { chartOf, readCells, type ChartData } from '../chart.ts';
import { ownFont, readFont, wordsAsDrawing } from '../drawings.ts';
import { FORMAT } from '../gpu/gpu.ts';
import { fitted, placeIn, type Keeper, type Thing } from './keeper.ts';

type Drawn = { canvas: OffscreenCanvas };

export class Pictures {
  /** What Chart nodes show. The engine only sends a table when it is another one. */
  private charts = new Map<number, ChartData>();
  /** Drawings that the engine gets after this frame, as it can't take them while it runs. */
  private drawings = new Map<number, string>();

  constructor(
    private readonly keeper: Keeper,
    private readonly give: (node: number, drawing: string) => void,
  ) {}

  /** An empty canvas as large as the project. */
  private canvas(it: Thing & Partial<Drawn>) {
    const { width, height } = this.keeper.flow;
    it.canvas ??= new OffscreenCanvas(width, height);
    const context = it.canvas.getContext('2d')!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    return context;
  }
  private send(it: Thing & Partial<Drawn>) {
    this.keeper.gpu.upload(it.canvas!, this.keeper.textureOf(it));
    return it.texture;
  }

  picture(node: FlowNode, [how]: Float32Array): number {
    const it = this.keeper.fromFile<Drawn & { image: ImageBitmap }>(node, async (file, it) => {
      const image = (it.image = await createImageBitmap(file));
      it.onEnd(() => image.close());
    });
    if (!it?.image) return 0;
    if (it.drawn === String(how)) return it.texture;
    it.drawn = String(how);
    const { width: w, height: h } = this.keeper.flow;
    const [width, height] = fitted(how, [it.image.width, it.image.height], [w, h]);
    this.canvas(it).drawImage(it.image, (w - width) / 2, (h - height) / 2, width, height);
    return this.send(it);
  }

  /** What a node says, with the numbers that it gets. */
  private textOf(node: FlowNode, decimals: number, values: number[]) {
    return String(node.settings.text).replace(/\{(\d+)\}/g, (_, n) =>
      (values[Number(n) - 1] ?? 0).toFixed(Math.max(0, Math.min(6, Math.round(decimals)))),
    );
  }
  words(node: FlowNode, [size, weight, r, g, b, x, y, align, decimals, ...values]: Float32Array | number[]): number {
    const text = this.textOf(node, decimals, values);
    const it = this.keeper.of<Drawn>(node);
    const key = [text, node.settings.font, size, weight, r, g, b, x, y, align].join('|');
    if (it.drawn === key) return it.texture;
    it.drawn = key;
    const context = this.canvas(it);
    const { width: w, height: h } = this.keeper.flow;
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
  /** Words as a shape. The engine places them, so only what changes the outlines is looked at here. */
  outlines(node: FlowNode, [font, , spacing, align, decimals, , , , ...values]: Float32Array | number[]) {
    const { keeper } = this;
    const file = String(node.settings.file ?? '');
    const it = keeper.of<{ font: Font }>(node, file ? keeper.fileKey(file) : `${Math.round(font)}`);
    keeper.start(node.id, it, async () => {
      it.font = file ? await readFont(await (await keeper.file(file)).arrayBuffer()) : await ownFont(Math.round(font));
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
    for (const [id, text] of this.drawings) this.give(id, text);
    this.drawings.clear();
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
  /** Only these nodes are still there, and are charts. */
  setCharts(ids: Set<number>) {
    for (const id of this.charts.keys()) if (!ids.has(id)) this.charts.delete(id);
  }
  chart(node: FlowNode, numbers: Float32Array, time: number): number {
    const data = this.charts.get(node.id);
    const { keeper } = this;
    const { gpu, flow } = keeper;
    const it = keeper.of<{ chart: TextureChart }>(node);
    keeper.start(node.id, it, async () => {
      const chart = (it.chart = await createTextureChart(gpu.device, FORMAT));
      it.onEnd(() => chart.destroy());
    });
    if (!data || !it.chart) return 0;
    const { x, y, series } = node.settings;
    const columns = { x: String(x), y: String(y), series: String(series) };
    // A signal goes on by itself, and a table is only drawn again when something is different.
    const key = [data.count, x, y, series, data.rows.length ? '' : time, ...numbers].join('|');
    if (it.drawn === key) return it.texture;
    it.drawn = key;
    const chart = chartOf(data, numbers, columns, time, flow.width, flow.height);
    if (!chart) return 0;
    it.chart.draw(gpu.viewOf(keeper.textureOf(it)), chart.def, chart.props, chart.options);
    return it.texture;
  }

  animation(node: FlowNode, [speed, loop, fit, value]: Float32Array, time: number, picture: number): number {
    const { flow, gpu } = this.keeper;
    const { width, height } = flow;
    const read = async (file: Blob, it: Thing & { player?: YggPlayer }) => {
      const animation = await decode(new Uint8Array(await file.arrayBuffer()));
      const canvas = document.createElement('canvas');
      // The player measures its canvas, so it has to be in the page, where nobody sees it.
      const box = document.createElement('div');
      box.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px;visibility:hidden`;
      canvas.style.cssText = `width:${width}px;height:${height}px`;
      box.append(canvas);
      document.body.append(box);
      it.onEnd(() => box.remove());
      // A project may come from anyone, and expressions are JavaScript, so they stay off.
      canvas.width = width;
      canvas.height = height;
      it.texture = gpu.drawInto(canvas, width, height);
      const player = createPlayerFromAnimation(canvas, animation, {
        gpuDevice: gpu.device as never,
        autoplay: false,
        dpr: 1,
        fit: fit > 0.5 ? 'cover' : 'contain',
        muted: true,
        expressions: false,
      });
      await player.ready;
      it.onEnd(() => player.destroy());
      it.player = player;
    };
    const it = this.keeper.fromFile<{ player: YggPlayer }>(node, read, String(Math.round(fit)));
    if (!it) return 0;
    const player = it.player as (YggPlayer & { frameRate?: number }) | undefined;
    if (!player) return 0;
    if (picture && player.imageIds.length) player.setTexture(player.imageIds[0], gpu.textureOf(picture));
    const info = player as unknown as { inPoint: number; outPoint: number; frameRate: number };
    const first = info.inPoint ?? 0;
    const rate = info.frameRate || 60;
    const frame = first + placeIn(time, speed, (info.outPoint - first) / rate, loop > 0.5) * rate;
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
}
