import { Splitter } from '@mozabes/ygg-ui';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Timeline } from './timeline/Timeline.tsx';
import styles from './App.module.css';

/** How wide the output and settings are at first and at least, in pixels. At most, they take half of the window. */
const SIDE = { first: 368, least: 280 };

/** The graph with the output and settings beside it, and the timeline below. Their edges can be dragged. */
export function Layout({
  children,
  side,
  hasTimeline,
  onToggleTimeline,
}: {
  children: ReactNode;
  /** Without it, the graph is as wide as the window. */
  side: ReactNode;
  hasTimeline: boolean;
  onToggleTimeline(): void;
}) {
  const main = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: innerWidth, height: 900 });
  const [sideWidth, setSideWidth] = useState(SIDE.first);
  const [timelineHeight, setTimelineHeight] = useState(200);
  const [dragged, setDragged] = useState<number | null>(null);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([it]) => {
      setSize({ width: it.contentRect.width, height: it.contentRect.height });
    });
    watch.observe(main.current!);
    return () => watch.disconnect();
  }, []);
  // Opening the timeline starts over.
  const [had, setHad] = useState(hasTimeline);
  if (had !== hasTimeline) {
    setHad(hasTimeline);
    setDragged(null);
  }
  // The timeline is as high as what is in it, up to a third of the window, and dragging its edge only makes it lower.
  const fitting = 100 - (Math.min(timelineHeight, innerHeight / 3) / Math.max(1, size.height)) * 100;
  // The splitter counts in shares of the window, and the settings keep their width when the window changes.
  const beside = (pixels: number) => Math.max(50, 100 - (pixels / Math.max(1, size.width)) * 100);
  return (
    <>
      <Splitter
        ref={main}
        orientation="vertical"
        value={Math.max(dragged ?? fitting, fitting)}
        defaultValue={fitting}
        onChange={(it) => setDragged(it === fitting ? null : it)}
        min={fitting}
        max={Math.max(92, fitting)}
        className={styles.main}
        handleLabel="Resize the timeline"
        collapsed={!hasTimeline && 'second'}
      >
        <Splitter
          value={beside(sideWidth)}
          defaultValue={beside(SIDE.first)}
          onChange={(it) => setSideWidth((1 - it / 100) * size.width)}
          min={50}
          max={beside(SIDE.least)}
          handleLabel="Resize the output and settings"
          collapsed={!side && 'second'}
        >
          {children}
          {side}
        </Splitter>
        <Timeline onToggle={onToggleTimeline} onHeight={setTimelineHeight} />
      </Splitter>
      {!hasTimeline && (
        <div className={styles.transport}>
          <Timeline isBar onToggle={onToggleTimeline} />
        </div>
      )}
    </>
  );
}
