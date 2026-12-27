import {
  Button,
  ChevronDownIcon,
  ChevronUpIcon,
  Icon,
  MinusIcon,
  NumberInput,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  Range,
  Select,
  SkipBackIcon,
  Stack,
  Text,
  Tooltip,
  TrashIcon,
} from '@mozabes/ygg-ui';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as edits from '../flow/edits.ts';
import { newDrag, useStore } from '../flow/store.ts';
import { EASES, nameOf, settingOf, type Ease, type FlowNode, type Key } from '../flow/types.ts';
import { keepVolume } from './files.ts';
import { useIsPlaying, useSession, useSlow } from './session.ts';
import styles from './Timeline.module.css';

export const clock = (time: number) => `${Math.floor(time / 60)}:${(time % 60).toFixed(2).padStart(5, '0')}`;

type Chosen = { node: number; key: string; time: number } | null;
type Lane = { id: string; node: FlowNode; key?: string; isSound?: boolean };

/** Steps between the ruler's marks that people count in. */
const step = (pixelsPerSecond: number) =>
  [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((it) => it * pixelsPerSecond >= 70) ?? 1200;

interface Props {
  /** Only what plays and pauses. */
  isBar?: boolean;
  onToggle(): void;
  /** Told how high it is with everything in it. */
  onHeight?(pixels: number): void;
}

export function Timeline({ isBar, onToggle, onHeight }: Props) {
  const session = useSession();
  const { store } = session;
  const flow = useStore(store, (it) => it.flow);
  const selected = useStore(store, (it) => it.selected);
  const isPlaying = useIsPlaying();
  const [chosen, setChosen] = useState<Chosen>(null);
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const headTop = useRef<HTMLElement>(null);
  const clockText = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(800);
  const bar = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  const lanes = useMemo<Lane[]>(
    () =>
      flow.nodes.flatMap((node) => [
        ...(node.kind === 'audio'
          ? [{ id: `${node.id} sound`, node, isSound: true }]
          : node.clip
            ? [{ id: `${node.id} clip`, node }]
            : []),
        ...Object.keys(node.keys).map((key) => ({ id: `${node.id} ${key}`, node, key })),
      ]),
    [flow],
  );

  useEffect(() => {
    if (!scroller.current) return;
    const watch = new ResizeObserver(([it]) => setWidth(it.contentRect.width - names.current!.offsetWidth));
    watch.observe(scroller.current);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!onHeight || !names.current) return;
    const top = names.current.getBoundingClientRect().top;
    const last = hint.current ?? names.current.lastElementChild!;
    const scrollbar = scroller.current!.offsetHeight - scroller.current!.clientHeight;
    onHeight(bar.current!.offsetHeight + last.getBoundingClientRect().bottom - top + scrollbar + 12);
  }, [onHeight, lanes.length, zoom > 1]);
  // Once something else is clicked, Delete is about that.
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (!section.current?.contains(e.target as Node)) setChosen(null);
    };
    addEventListener('pointerdown', press, { capture: true });
    return () => removeEventListener('pointerdown', press, { capture: true });
  }, []);
  const long = Math.max(200, width * zoom - 24);
  const perSecond = long / flow.length;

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
  useEffect(() => {
    if (isPlaying) isFollowing.current = true;
  }, [isPlaying]);

  // What is at `x` on the page stays there, whatever the zoom.
  const zoomed = useRef(1);
  const held = useRef<{ x: number; part: number } | null>(null);
  const zoomTo = (to: number, x: number, part?: number) => {
    const next = Math.min(40, Math.max(1, to));
    if (next === zoomed.current || !area.current) return;
    const at = area.current.getBoundingClientRect();
    const from = Math.max(x, names.current!.getBoundingClientRect().right);
    held.current = { x: from, part: part ?? Math.min(1, Math.max(0, (from - at.left) / at.width)) };
    zoomed.current = next;
    setZoom(next);
  };
  /** Zooms around the playhead, which comes to the middle if it was out of sight. */
  const zoomBy = (by: number) => {
    const left = names.current!.getBoundingClientRect().right;
    zoomTo(
      zoomed.current * by,
      left + (isHeadSeen() ? headAt() - scroller.current!.scrollLeft : width / 2),
      session.time / flow.length,
    );
  };
  // Ctrl and the wheel, or a pinch, zooms the timeline in place of the page.
  useEffect(() => {
    const it = section.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      // A pinch comes in much smaller steps than a wheel.
      zoomTo(zoomed.current * Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX);
    };
    it.addEventListener('wheel', wheel, { passive: false });
    return () => it.removeEventListener('wheel', wheel);
  }, []);
  useLayoutEffect(() => {
    const it = held.current;
    if (!it || !area.current) return;
    held.current = null;
    const at = area.current.getBoundingClientRect();
    scroller.current!.scrollLeft += at.left + it.part * at.width - it.x;
    isFollowing.current = isHeadSeen();
  }, [zoom]);

  useEffect(() => {
    const show = () => {
      for (const it of [head.current, headTop.current])
        if (it) it.style.transform = `translateX(${session.time * perSecond}px)`;
      if (scroller.current && zoom > 1 && !isDragging.current) {
        if (isHeadSeen()) isFollowing.current = true;
        else if (isFollowing.current) scroller.current.scrollLeft = headAt() - width * 0.05;
      }
      if (clockText.current) clockText.current.textContent = clock(session.time);
    };
    show();
    return session.onFrame(show);
  }, [session, perSecond, width]);

  const timeAt = (e: { clientX: number }) =>
    Math.max(0, Math.min(flow.length, (e.clientX - area.current!.getBoundingClientRect().left) / perSecond));
  const drag = (e: React.PointerEvent, go: (time: number, merge: number, isFree: boolean) => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    isDragging.current = true;
    const merge = newDrag();
    const move = (m: PointerEvent) => go(timeAt(m), merge, m.altKey);
    const up = () => {
      isDragging.current = false;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };
  const near = (time: number) => Number(time.toFixed(2));
  /** The closest of these times, if it is only a few pixels away. */
  const snap = (time: number, to: number[]) => {
    const best = to.reduce((a, b) => (Math.abs(b - time) < Math.abs(a - time) ? b : a), Infinity);
    return Math.abs(best - time) * perSecond <= 6 ? best : near(time);
  };

  const marks = useMemo(() => {
    const each = step(perSecond);
    return Array.from({ length: Math.floor(flow.length / each) + 1 }, (_, i) => i * each);
  }, [perSecond, flow.length]);

  const chosenKey =
    chosen &&
    flow.nodes
      .find((it) => it.id === chosen.node)
      ?.keys[chosen.key]?.find((k) => Math.abs(k.time - chosen.time) < 0.005);
  const editKey = (to: Partial<Key>) => {
    if (!chosen || !chosenKey) return;
    const next = { ...chosenKey, ...to };
    store.edit(
      (it) =>
        edits.setKeys(it, chosen.node, chosen.key, [
          ...(edits.byId(it).get(chosen.node)?.keys[chosen.key] ?? []).filter(
            (k) => Math.abs(k.time - chosen.time) > 0.005 && Math.abs(k.time - next.time) > 0.005,
          ),
          next,
        ]),
      'key',
    );
    setChosen({ ...chosen, time: next.time });
  };
  const removeKey = () => {
    if (!chosen) return;
    store.edit((it) =>
      edits.setKeys(
        it,
        chosen.node,
        chosen.key,
        (edits.byId(it).get(chosen.node)?.keys[chosen.key] ?? []).filter((k) => Math.abs(k.time - chosen.time) > 0.005),
      ),
    );
    setChosen(null);
  };
  useEffect(() => {
    if (!chosenKey) return;
    const press = (e: KeyboardEvent) => {
      if (
        (e.key !== 'Delete' && e.key !== 'Backspace') ||
        (e.target as Element).closest('input, textarea, [contenteditable]')
      )
        return;
      e.stopImmediatePropagation();
      removeKey();
    };
    addEventListener('keydown', press, { capture: true });
    return () => removeEventListener('keydown', press, { capture: true });
  });

  return (
    <section ref={section} className={styles.timeline} aria-label="Timeline">
      <Stack
        ref={bar}
        direction="row"
        gap="medium"
        align="center"
        className={styles.bar}
        onClick={(e) => {
          if (!(e.target as Element).closest('button, [data-keep]')) onToggle();
        }}
      >
        <Button size="small" variant="neutral" circle aria-label="Back to the start" onClick={() => session.seek(0)}>
          <SkipBackIcon />
        </Button>
        <Button
          size="small"
          variant="primary"
          circle
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={() => session.play()}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <Text as="span" numeric size="small" data-keep>
          <span ref={clockText} /> <span className={styles.faint}>of {clock(flow.length)}</span>
        </Text>
        {chosen && chosenKey && (
          <Stack direction="row" gap="small" align="center" className={styles.keyEdit} data-keep>
            <Text as="span" size="small" tone="muted">
              {nameOf(store.node(chosen.node)!)}, {settingOf(store.node(chosen.node)!, chosen.key)?.label.toLowerCase()}
            </Text>
            <NumberInput
              size="small"
              aria-label="Value"
              value={chosenKey.value}
              step={0.01}
              onChange={(value) => editKey({ value })}
            />
            <Select
              size="small"
              inline
              aria-label="How it goes on"
              value={chosenKey.ease}
              onChange={(e) => editKey({ ease: e.target.value as Ease })}
            >
              {EASES.map((it) => (
                <option key={it} value={it}>
                  {it[0].toUpperCase() + it.slice(1)}
                </option>
              ))}
            </Select>
            <Button size="small" variant="neutral" circle aria-label="Delete the key" onClick={removeKey}>
              <TrashIcon />
            </Button>
          </Stack>
        )}
        <Stats />
        {!isBar && (
          <Stack direction="row" gap="small" align="center" data-keep>
            <Tooltip content="Zoom out">
              <Button
                size="small"
                variant="neutral"
                circle
                aria-label="Zoom out"
                disabled={zoom === 1}
                onClick={() => zoomBy(1 / 1.5)}
              >
                <MinusIcon />
              </Button>
            </Tooltip>
            <Tooltip content="Zoom in (Ctrl + scroll)">
              <Button
                size="small"
                variant="neutral"
                circle
                aria-label="Zoom in"
                disabled={zoom === 40}
                onClick={() => zoomBy(1.5)}
              >
                <PlusIcon />
              </Button>
            </Tooltip>
            <Tooltip content="Show the whole timeline">
              <Button
                size="small"
                variant="neutral"
                aria-label="Fit the timeline"
                disabled={zoom === 1}
                onClick={() => zoomBy(0)}
              >
                Fit
              </Button>
            </Tooltip>
          </Stack>
        )}
        <Volume />
        <Tooltip content={`${isBar ? 'Open' : 'Close'}: timeline (T)`}>
          <Button
            size="small"
            variant="neutral"
            circle
            aria-label={`${isBar ? 'Open' : 'Close'} the timeline`}
            aria-expanded={!isBar}
            onClick={onToggle}
          >
            {isBar ? <ChevronUpIcon /> : <ChevronDownIcon />}
          </Button>
        </Tooltip>
      </Stack>
      {!isBar && (
        <div
          ref={scroller}
          className={styles.body}
          onScroll={() => {
            isFollowing.current = isHeadSeen();
          }}
        >
          <div className={styles.corner} />
          <div ref={names} className={styles.names}>
            {lanes.map((it) => (
              <Button
                key={it.id}
                size="small"
                variant="text"
                block
                className={styles.name}
                data-selected={selected.has(it.node.id) || undefined}
                onClick={() => {
                  store.enter(it.node.within);
                  store.select([it.node.id]);
                }}
              >
                <Text as="span" size="xSmall" lines={1}>
                  {nameOf(it.node)}
                  {it.key ? (
                    <span className={styles.faint}> {settingOf(it.node, it.key)?.label.toLowerCase()}</span>
                  ) : null}
                </Text>
              </Button>
            ))}
          </div>
          <div ref={area} className={styles.area} style={{ width: long }}>
            <div
              className={styles.ruler}
              onPointerDown={(e) => {
                session.seek(timeAt(e));
                drag(e, (time) => session.seek(time));
              }}
            >
              {marks.map((it) => (
                <span key={it} style={{ left: it * perSecond }}>
                  {it >= 60
                    ? `${Math.floor(it / 60)}:${String(Math.round(it % 60)).padStart(2, '0')}`
                    : `${Number(it.toFixed(2))}s`}
                </span>
              ))}
              <i ref={headTop} />
            </div>
            {lanes.map((lane) => {
              const { node, key } = lane;
              if (!key) {
                const [start, end] = node.clip ?? [0, flow.length];
                const set = (clip: [number, number], merge: number) =>
                  store.edit((it) => edits.change(it, node.id, { clip }), merge);
                return (
                  <div key={lane.id} className={styles.lane}>
                    <div
                      className={styles.clip}
                      data-sound={lane.isSound || undefined}
                      style={{ left: start * perSecond, width: (end - start) * perSecond }}
                      onPointerDown={(e) => {
                        store.select([node.id]);
                        if (!node.clip) return;
                        const grabbed = timeAt(e) - start;
                        drag(e, (time, merge) => {
                          const to = near(Math.max(0, Math.min(flow.length - (end - start), time - grabbed)));
                          set([to, near(to + end - start)], merge);
                        });
                      }}
                    >
                      {lane.isSound && (
                        <Waveform
                          node={node.id}
                          file={String(node.settings.file)}
                          width={(end - start) * perSecond}
                          seconds={end - start}
                        />
                      )}
                      <i
                        data-end="start"
                        onPointerDown={(e) =>
                          drag(e, (time, merge) => set([near(Math.min(time, end - 0.05)), end], merge))
                        }
                      />
                      <i
                        data-end="end"
                        onPointerDown={(e) =>
                          drag(e, (time, merge) => set([start, near(Math.max(time, start + 0.05))], merge))
                        }
                      />
                    </div>
                  </div>
                );
              }
              const keys = node.keys[key];
              return (
                <div
                  key={lane.id}
                  className={styles.lane}
                  onDoubleClick={(e) => {
                    const time = near(timeAt(e));
                    const before = [...keys].reverse().find((k) => k.time <= time) ?? keys[0];
                    store.edit((it) => edits.setKey(it, node.id, key, { ...before, time }));
                    setChosen({ node: node.id, key, time });
                  }}
                >
                  <div
                    className={styles.span}
                    style={{ left: keys[0].time * perSecond, width: (keys.at(-1)!.time - keys[0].time) * perSecond }}
                  />
                  {keys.map((k, i) => (
                    <button /* ygg-allow: a key on the timeline is a drawn mark */
                      key={i}
                      type="button"
                      className={styles.key}
                      style={{ left: k.time * perSecond }}
                      aria-label={`Key at ${clock(k.time)}: ${k.value}`}
                      data-chosen={
                        (chosen?.node === node.id && chosen.key === key && Math.abs(chosen.time - k.time) < 0.005) ||
                        undefined
                      }
                      onDoubleClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        store.select([node.id]);
                        setChosen({ node: node.id, key, time: k.time });
                        const others = keys.filter((o) => o !== k);
                        const grabbed = timeAt(e) - k.time;
                        // It stops at the playhead and at the keys in other rows, unless Alt is held.
                        const stops = flow.nodes.flatMap((n) =>
                          Object.entries(n.keys).flatMap(([name, all]) =>
                            n === node && name === key ? [] : all.map((o) => o.time),
                          ),
                        );
                        drag(e, (at, merge, isFree) => {
                          const time = Math.max(0, Math.min(flow.length, at - grabbed));
                          const to = isFree
                            ? near(time)
                            : snap(time, session.isPlaying ? stops : [...stops, session.time]);
                          if (others.some((o) => Math.abs(o.time - to) < 0.01)) return;
                          store.edit((it) => edits.setKeys(it, node.id, key, [...others, { ...k, time: to }]), merge);
                          setChosen({ node: node.id, key, time: to });
                        });
                      }}
                    />
                  ))}
                </div>
              );
            })}
            <div ref={head} className={styles.head} />
            {!lanes.length && (
              <Text ref={hint} size="small" tone="muted" className={styles.hint}>
                Press the diamond beside a setting to move it over time.
              </Text>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const isMute = (it: ReturnType<typeof useSession>) =>
  !it.engine.sound.isAllowed && it.store.flow.nodes.some((n) => n.kind === 'speaker');
const read = (it: ReturnType<typeof useSession>) =>
  `${it.stats.frames} frames a second, ${it.stats.engine.toFixed(1)} ms each`;
function Stats() {
  const stats = useSlow(read);
  return (
    <Text as="span" size="xSmall" tone="muted" numeric className={styles.stats}>
      {useSlow(isMute) ? 'Click anywhere to hear it' : stats}
    </Text>
  );
}

/** How loud it is here. Speaker's own volume belongs to the project. */
function Volume() {
  const { sound } = useSession().engine;
  const [, show] = useState({});
  const set = (volume: number, isMuted: boolean) => {
    sound.setVolume(volume, isMuted);
    keepVolume(volume, isMuted);
    show({});
  };
  const { volume, isMuted } = sound;
  const name = isMuted ? 'Unmute' : 'Mute';
  return (
    <Stack direction="row" gap="small" align="center" className={styles.volume} data-keep>
      <Tooltip content={name}>
        <Button size="small" variant="neutral" circle aria-label={name} onClick={() => set(volume, !isMuted)}>
          <Icon>
            <path d="M11 5 6.5 9H3v6h3.5l4.5 4z" />
            <path
              d={
                isMuted
                  ? 'm16 9.5 5 5m0-5-5 5'
                  : volume > 0.5
                    ? 'M15 9a4.2 4.2 0 0 1 0 6m2.8-8.8a8.2 8.2 0 0 1 0 11.6'
                    : 'M15 9a4.2 4.2 0 0 1 0 6'
              }
            />
          </Icon>
        </Button>
      </Tooltip>
      {/* All the way down is muted, and Unmute goes back to what it was before. */}
      <Range
        aria-label="Volume"
        min={0}
        max={1}
        step={0.01}
        value={isMuted ? 0 : volume}
        tooltip="none"
        format={(it) => `${Math.round(it * 100)}%`}
        onValueChange={(it) => (it > 0 ? set(it, false) : set(Math.max(volume, 0.25), true))}
      />
    </Stack>
  );
}

const Waveform = memo(function Waveform({
  node,
  file,
  width,
  seconds,
}: {
  node: number;
  file: string;
  width: number;
  seconds: number;
}) {
  const session = useSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const isThere = useSlow(
    useMemo(() => (it: typeof session) => it.engine.sources.soundOf(node)?.length ?? 0, [node, session]),
  );
  useEffect(() => {
    const it = canvas.current!;
    const sound = session.engine.sources.soundOf(node);
    const w = (it.width = Math.min(4000, Math.max(1, Math.round(width))));
    const h = (it.height = 26);
    const context = it.getContext('2d')!;
    context.clearRect(0, 0, w, h);
    if (!sound) return;
    context.fillStyle = getComputedStyle(it).color;
    const data = sound.getChannelData(0);
    const per = (seconds * sound.sampleRate) / w;
    const skip = Math.max(1, Math.floor(per / 60));
    for (let x = 0; x < w; x++) {
      let most = 0;
      for (let i = Math.floor(x * per); i < (x + 1) * per; i += skip)
        most = Math.max(most, Math.abs(data[i % data.length]));
      const tall = Math.max(1, Math.min(1, most) * h);
      context.fillRect(x, (h - tall) / 2, 1, tall);
    }
  }, [session, node, file, width, seconds, isThere]);
  return <canvas ref={canvas} aria-hidden="true" />;
});
