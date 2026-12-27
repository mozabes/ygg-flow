/** Which part of the graph is seen. It moves the elements itself, as drawing the graph again each time is too slow. */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Smaller than this, the words on the nodes can't be read. On a phone that is held close, less will do. */
const READABLE = { desk: 0.75, phone: 0.5 };
const LEAST = 0.12;
const MOST = 2.5;
/** The room around a graph that is shown whole. */
const AROUND = 48;
const EDGE = 24;

export class Camera {
  private x = 40;
  private y = 40;
  zoom = 1;
  private box!: HTMLElement;
  private layer!: HTMLElement;
  private dots!: HTMLElement;

  /** `onPinch` is told when a second finger comes. Gives what stops it all. */
  attach(box: HTMLElement, layer: HTMLElement, dots: HTMLElement, onPinch: () => void) {
    Object.assign(this, { box, layer, dots });
    const stop = [this.followWheel(), this.followFingers(onPinch)];
    return () => stop.forEach((it) => it());
  }

  private set(x: number, y: number, zoom = this.zoom) {
    Object.assign(this, { x, y, zoom });
    this.layer.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    // Not on the box itself, where all of the nodes would inherit it.
    this.dots.style.backgroundPosition = `${x}px ${y}px`;
    const gap = 28 * zoom * (zoom < 0.45 ? 4 : 1);
    this.dots.style.backgroundSize = `${gap}px ${gap}px`;
  }
  /** Zooms so that what is at `from` in the box is at `to` after it. */
  private zoomTo(wanted: number, from: [number, number], to = from) {
    const zoom = Math.min(MOST, Math.max(LEAST, wanted));
    const k = zoom / this.zoom;
    this.set(to[0] - (from[0] - this.x) * k, to[1] - (from[1] - this.y) * k, zoom);
  }

  /** From the window to the graph. */
  place(x: number, y: number): [number, number] {
    const at = this.box.getBoundingClientRect();
    return [(x - at.left - this.x) / this.zoom, (y - at.top - this.y) / this.zoom];
  }
  middle(): [number, number] {
    const at = this.box.getBoundingClientRect();
    return this.place(at.left + at.width / 2, at.top + at.height / 2);
  }
  /** Moves along with a pointer, from where it is now. */
  grab(start: { clientX: number; clientY: number }) {
    const { x, y } = this;
    return (now: PointerEvent) => this.set(x + now.clientX - start.clientX, y + now.clientY - start.clientY);
  }

  /** Shows all of the graph. */
  fit(all: Box | null) {
    if (!all) return this.set(40, 40, 1);
    const { clientWidth: width, clientHeight: height } = this.box;
    const zoom = Math.min(
      1,
      (width - 2 * AROUND) / (all.right - all.left),
      (height - 2 * AROUND) / (all.bottom - all.top),
    );
    this.set((width - (all.left + all.right) * zoom) / 2, (height - (all.top + all.bottom) * zoom) / 2, zoom);
  }
  /**
   * For a graph that was just opened. If it could only be read in part, that begins at its `first` node, and Fit shows
   * it whole.
   */
  open(all: Box | null, first: Box | null, isPhone: boolean) {
    this.fit(all);
    const zoom = isPhone ? READABLE.phone : READABLE.desk;
    if (!all || !first || this.zoom >= zoom) return;
    const { clientHeight: height } = this.box;
    const middle = ((first.top + first.bottom) / 2) * zoom;
    const high = (all.bottom - all.top) * zoom;
    // Up and down, no more is empty than has to be.
    const highest = AROUND - all.top * zoom;
    const lowest = height - AROUND - all.bottom * zoom;
    const y =
      high <= height - 2 * AROUND ? (highest + lowest) / 2 : Math.max(lowest, Math.min(highest, height / 2 - middle));
    this.set(EDGE - all.left * zoom, y, zoom);
  }
  /** Moves the graph up if a node is lower than `bottom`, in the window. */
  raise(node: Box, bottom: number) {
    const { top } = this.box.getBoundingClientRect();
    const over = top + this.y + node.bottom * this.zoom + EDGE - bottom;
    // Its title stays on the screen, however high it is.
    if (over > 0) this.set(this.x, this.y - Math.max(0, Math.min(over, this.y + node.top * this.zoom - EDGE)));
  }
  /** Moves as little as it takes to see a node. */
  reveal(node: Box) {
    const { clientWidth, clientHeight } = this.box;
    const into = (at: number, from: number, to: number, size: number) => {
      const [low, high] = [EDGE - from * this.zoom, size - EDGE - to * this.zoom];
      return at < low ? low : Math.max(low, Math.min(at, high));
    };
    this.set(into(this.x, node.left, node.right, clientWidth), into(this.y, node.top, node.bottom, clientHeight));
  }

  private followWheel() {
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // Two fingers move the graph, and a wheel or a pinch zooms.
      if (!e.ctrlKey && (e.deltaX !== 0 || (e.deltaMode === 0 && Math.abs(e.deltaY) < 40)))
        return this.set(this.x - e.deltaX, this.y - e.deltaY);
      const at = this.box.getBoundingClientRect();
      const by = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      this.zoomTo(this.zoom * by, [e.clientX - at.left, e.clientY - at.top]);
    };
    const { box } = this;
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }
  private followFingers(onPinch: () => void) {
    const { box } = this;
    const fingers = new Map<number, [number, number]>();
    /** The middle of two fingers, and how far apart they are. */
    const pinch = () => {
      const [[x, y], [x2, y2]] = [...fingers.values()];
      const at = box.getBoundingClientRect();
      const middle: [number, number] = [(x + x2) / 2 - at.left, (y + y2) / 2 - at.top];
      return { middle, apart: Math.max(1, Math.hypot(x - x2, y - y2)) };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size < 2) return;
      e.stopPropagation();
      onPinch();
    };
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const old = fingers.size === 2 ? pinch() : null;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (!old) return;
      const now = pinch();
      this.zoomTo((this.zoom * now.apart) / old.apart, old.middle, now.middle);
    };
    const up = (e: PointerEvent) => fingers.delete(e.pointerId);
    const stop = new AbortController();
    const { signal } = stop;
    box.addEventListener('pointerdown', down, { capture: true, signal });
    addEventListener('pointermove', move, { signal });
    addEventListener('pointerup', up, { signal });
    addEventListener('pointercancel', up, { signal });
    return () => stop.abort();
  }
}
