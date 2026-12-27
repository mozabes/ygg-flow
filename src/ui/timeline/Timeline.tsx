import {
  Button,
  ChevronDownIcon,
  ChevronUpIcon,
  MinusIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SkipBackIcon,
  Stack,
  Text,
  Tooltip,
} from '@mozabes/ygg-ui';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as edits from '../../flow/edits.ts';
import { useStore } from '../../flow/store.ts';
import { nameOf, settingOf, type FlowNode } from '../../flow/types.ts';
import { useIsPlaying, useSession, useSlow, type Session } from '../session.ts';
import { KeyEdit } from './KeyEdit.tsx';
import { ClipLane, KeyLane, lanesOf, type Chosen } from './Lanes.tsx';
import { Volume } from './Sound.tsx';
import { MOST_ZOOM, clock, useView, type View } from './useView.ts';
import styles from './Timeline.module.css';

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
  const isPlaying = useIsPlaying();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const view = useView(flow.length);
  const { section, scroller, names, area, head, clockText } = view.parts;
  const bar = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  const lanes = useMemo(() => lanesOf(flow), [flow]);

  const hasScrollbar = view.zoom > 1;
  useLayoutEffect(() => {
    if (!onHeight || !names.current) return;
    const top = names.current.getBoundingClientRect().top;
    const last = hint.current ?? names.current.lastElementChild!;
    const scrollbar = scroller.current!.offsetHeight - scroller.current!.clientHeight;
    onHeight(bar.current!.offsetHeight + last.getBoundingClientRect().bottom - top + scrollbar + 12);
  }, [onHeight, names, scroller, lanes.length, hasScrollbar]);
  // Once something else is clicked, Delete is about that.
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (!section.current?.contains(e.target as Node)) setChosen(null);
    };
    addEventListener('pointerdown', press, { capture: true });
    return () => removeEventListener('pointerdown', press, { capture: true });
  }, [section]);

  const chosenNode = chosen ? flow.nodes.find((it) => it.id === chosen.node) : undefined;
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
        {chosen && edits.keyAt(chosenNode, chosen.key, chosen.time) && (
          <KeyEdit node={chosenNode!} chosen={chosen} onChoose={setChosen} />
        )}
        <Stats />
        {!isBar && <Zoom view={view} />}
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
        <div ref={scroller} className={styles.body} onScroll={view.onScroll}>
          <div className={styles.corner} />
          <div ref={names} className={styles.names}>
            {lanes.map((it) => (
              <LaneName key={it.id} node={it.node} name={it.key} />
            ))}
          </div>
          <div ref={area} className={styles.area} style={{ width: view.long }}>
            <Ruler view={view} length={flow.length} />
            {lanes.map(({ id, ...it }) =>
              it.key ? (
                <KeyLane
                  key={id}
                  node={it.node}
                  name={it.key}
                  view={view}
                  length={flow.length}
                  chosen={chosen}
                  onChoose={setChosen}
                />
              ) : (
                <ClipLane key={id} node={it.node} isSound={it.isSound} view={view} length={flow.length} />
              ),
            )}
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

/** Goes to the node that the row is of. */
function LaneName({ node, name }: { node: FlowNode; name?: string }) {
  const { store } = useSession();
  const isSelected = useStore(store, (it) => it.selected.has(node.id));
  return (
    <Button
      size="small"
      variant="text"
      block
      className={styles.name}
      data-selected={isSelected || undefined}
      onClick={() => {
        store.enter(node.within);
        store.select([node.id]);
      }}
    >
      <Text as="span" size="xSmall" lines={1}>
        {nameOf(node)}
        {name && <span className={styles.faint}> {settingOf(node, name)?.label.toLowerCase()}</span>}
      </Text>
    </Button>
  );
}

/** Steps between the ruler's marks that people count in. */
const step = (pixelsPerSecond: number) =>
  [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((it) => it * pixelsPerSecond >= 70) ?? 1200;
const mark = (time: number) =>
  time >= 60
    ? `${Math.floor(time / 60)}:${String(Math.round(time % 60)).padStart(2, '0')}`
    : `${Number(time.toFixed(2))}s`;

function Ruler({ view: { perSecond, timeAt, drag, parts }, length }: { view: View; length: number }) {
  const session = useSession();
  const each = step(perSecond);
  const marks = Array.from({ length: Math.floor(length / each) + 1 }, (_, i) => i * each);
  return (
    <div
      className={styles.ruler}
      onPointerDown={(e) => {
        session.seek(timeAt(e));
        drag(e, (time) => session.seek(time));
      }}
    >
      {marks.map((it) => (
        <span key={it} style={{ left: it * perSecond }}>
          {mark(it)}
        </span>
      ))}
      <i ref={parts.headTop} />
    </div>
  );
}

function Zoom({ view: { zoom, zoomBy } }: { view: View }) {
  const button = (tip: string, label: string, by: number, limit: number, face: ReactNode) => (
    <Tooltip content={tip}>
      <Button
        size="small"
        variant="neutral"
        circle={typeof face !== 'string'}
        aria-label={label}
        disabled={zoom === limit}
        onClick={() => zoomBy(by)}
      >
        {face}
      </Button>
    </Tooltip>
  );
  return (
    <Stack direction="row" gap="small" align="center" data-keep>
      {button('Zoom out', 'Zoom out', 1 / 1.5, 1, <MinusIcon />)}
      {button('Zoom in (Ctrl + scroll)', 'Zoom in', 1.5, MOST_ZOOM, <PlusIcon />)}
      {button('Show the whole timeline', 'Fit the timeline', 0, 1, 'Fit')}
    </Stack>
  );
}

const isMute = (it: Session) => !it.engine.sound.isAllowed && it.store.flow.nodes.some((n) => n.kind === 'speaker');
const speed = (it: Session) => `${it.stats.frames} frames a second, ${it.stats.engine.toFixed(1)} ms each`;
function Stats() {
  const stats = useSlow(speed);
  return (
    <Text as="span" size="xSmall" tone="muted" numeric className={styles.stats}>
      {useSlow(isMute) ? 'Click anywhere to hear it' : stats}
    </Text>
  );
}
