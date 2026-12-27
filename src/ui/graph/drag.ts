/** Follows one pointer from where it was pressed until it is let go. */
export class Drag {
  private stop: AbortController | null = null;

  /** `go` is told of each move once it is more than a tremble, and `end` whether there was one. */
  follow(start: React.PointerEvent, go: (e: PointerEvent) => void, end?: (e: PointerEvent, moved: boolean) => void) {
    const { pointerId, clientX, clientY } = start;
    const slack = start.pointerType === 'touch' ? 8 : 4;
    let moved = false;
    const stop = new AbortController();
    const { signal } = stop;
    this.stop = stop;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      moved ||= Math.hypot(e.clientX - clientX, e.clientY - clientY) >= slack;
      if (moved) go(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      this.letGo();
      end?.(e, moved);
    };
    addEventListener('pointermove', move, { signal });
    addEventListener('pointerup', up, { signal });
    addEventListener('pointercancel', up, { signal });
  }
  letGo() {
    this.stop?.abort();
    this.stop = null;
  }
}
