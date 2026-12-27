import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { newDrag } from '../../flow/store.ts';
import { useIsPlaying, useSession } from '../session.ts';

export const clock = (time: number) => `${Math.floor(time / 60)}:${(time % 60).toFixed(2).padStart(5, '0')}`;
export const near = (time: number) => Number(time.toFixed(2));
export const MOST_ZOOM = 40;

/** Told of each move, with a number for `store.edit` that makes all of them one step of undo. */
export type Go = (time: number, merge: number, isFree: boolean) => void;

/** Which part of the timeline is seen, and what is where on it. */
export function useView(length: number) {
  const session = useSession();
  const isPlaying = useIsPlaying();
  /** The whole timeline, what scrolls in it, the names on its left, and the rows. */
  const section = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  /** The line of the playhead, its top, and the clock. */
  const head = useRef<HTMLDivElement>(null);
  const headTop = useRef<HTMLElement>(null);
  const clockText = useRef<HTMLSpanElement>(null);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(800);
  const long = Math.max(200, width * zoom - 24);
  const perSecond = long / length;

  useEffect(() => {
    if (!scroller.current) return;
    const watch = new ResizeObserver(([it]) => setWidth(it.contentRect.width - names.current!.offsetWidth));
    watch.observe(scroller.current);
    return () => watch.disconnect();
  }, []);

  // Where the playhead is along the rows, and which part of them is seen.
  const headAt = () => area.current!.offsetLeft - names.current!.offsetWidth + session.time * perSecond;
  const isHeadSeen = () => {
    const at = headAt();
    const from = scroller.current!.scrollLeft;
    return at >= from && at <= from + width;
  };
  // The view goes along with the playhead, until someone scrolls it out of sight. It does so again once it is seen, or
  // on Play.
  const isFollowing = useRef(true);
  const isDragging = useRef(false);
  const lookForHead = useEffectEvent(() => {
    isFollowing.current = isHeadSeen();
  });
  useEffect(() => {
    if (isPlaying) isFollowing.current = true;
  }, [isPlaying]);
  const showHead = useEffectEvent(() => {
    for (const it of [head.current, headTop.current])
      if (it) it.style.transform = `translateX(${session.time * perSecond}px)`;
    if (scroller.current && zoom > 1 && !isDragging.current) {
      if (isHeadSeen()) isFollowing.current = true;
      else if (isFollowing.current) scroller.current.scrollLeft = headAt() - width * 0.05;
    }
    if (clockText.current) clockText.current.textContent = clock(session.time);
  });
  useEffect(() => {
    showHead();
    return session.onFrame(() => showHead());
  }, [session, perSecond, width]);

  // What is at `x` on the page stays there, whatever the zoom.
  const zoomed = useRef(1);
  const held = useRef<{ x: number; part: number } | null>(null);
  const zoomTo = (to: number, x: number, part?: number) => {
    const next = Math.min(MOST_ZOOM, Math.max(1, to));
    if (next === zoomed.current || !area.current) return;
    const at = area.current.getBoundingClientRect();
    const from = Math.max(x, names.current!.getBoundingClientRect().right);
    held.current = { x: from, part: part ?? Math.min(1, Math.max(0, (from - at.left) / at.width)) };
    zoomed.current = next;
    setZoom(next);
  };
  useLayoutEffect(() => {
    const it = held.current;
    if (!it || !area.current) return;
    held.current = null;
    const at = area.current.getBoundingClientRect();
    scroller.current!.scrollLeft += at.left + it.part * at.width - it.x;
    lookForHead();
  }, [zoom]);
  // Ctrl and the wheel, or a pinch, zooms the timeline in place of the page.
  const wheel = useEffectEvent((e: WheelEvent) => {
    if (!e.ctrlKey && !e.altKey) return;
    e.preventDefault();
    // A pinch comes in much smaller steps than a wheel.
    zoomTo(zoomed.current * Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX);
  });
  useEffect(() => {
    const it = section.current!;
    const listen = (e: WheelEvent) => wheel(e);
    it.addEventListener('wheel', listen, { passive: false });
    return () => it.removeEventListener('wheel', listen);
  }, []);

  const timeAt = (e: { clientX: number }) =>
    Math.max(0, Math.min(length, (e.clientX - area.current!.getBoundingClientRect().left) / perSecond));
  return {
    parts: { section, scroller, names, area, head, headTop, clockText },
    zoom,
    long,
    perSecond,
    timeAt,
    /** Zooms around the playhead, which comes to the middle if it was out of sight. */
    zoomBy: (by: number) => {
      const left = names.current!.getBoundingClientRect().right;
      const seen = isHeadSeen() ? headAt() - scroller.current!.scrollLeft : width / 2;
      zoomTo(zoomed.current * by, left + seen, session.time / length);
    },
    onScroll: () => {
      isFollowing.current = isHeadSeen();
    },
    drag: (e: React.PointerEvent, go: Go) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      isDragging.current = true;
      const merge = newDrag();
      const stop = new AbortController();
      const { signal } = stop;
      const up = () => {
        isDragging.current = false;
        stop.abort();
      };
      addEventListener('pointermove', (m) => go(timeAt(m), merge, m.altKey), { signal });
      addEventListener('pointerup', up, { signal });
      addEventListener('pointercancel', up, { signal });
    },
    /** The closest of these times, if it is only a few pixels away. */
    snap: (time: number, to: number[]) => {
      const best = to.reduce((a, b) => (Math.abs(b - time) < Math.abs(a - time) ? b : a), Infinity);
      return Math.abs(best - time) * perSecond <= 6 ? best : near(time);
    },
  };
}
export type View = ReturnType<typeof useView>;
