import { Button, MaximizeIcon, Text, Tooltip } from '@mozabes/ygg-ui';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../flow/store.ts';
import { useSession } from './session.ts';
import styles from './App.module.css';

/** What Screen shows. The pointer over it is what the Mouse node reads. */
export function Output({
  isShow,
  isBackdrop,
  onShow,
}: {
  isShow?: boolean;
  isBackdrop?: boolean;
  onShow?: () => void;
}) {
  const session = useSession();
  const { store, engine } = session;
  const width = useStore(store, (it) => it.flow.width);
  const height = useStore(store, (it) => it.flow.height);
  const hasScreen = useStore(store, (it) => it.flow.nodes.some((n) => n.kind === 'screen'));
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState([0, 0]);

  useEffect(() => {
    const it = engine.gpu.openScreen(canvas.current!);
    session.screens.add(it);
    return () => {
      it.close();
      session.screens.delete(it);
    };
  }, [session, engine]);
  useEffect(() => {
    const watch = new ResizeObserver(([it]) => {
      const { width: w, height: h } = it.contentRect;
      const k = isBackdrop ? Math.max(w / width, h / height) : Math.min(w / width, h / height);
      setSize([Math.floor(width * k), Math.floor(height * k)]);
    });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [width, height, isBackdrop]);

  const move = (e: React.PointerEvent) => {
    const at = e.currentTarget.getBoundingClientRect();
    const { mouse } = engine.sources.inputs;
    mouse.x = ((e.clientX - at.left) / at.width) * 2 - 1;
    mouse.y = 1 - ((e.clientY - at.top) / at.height) * 2;
  };
  const dpr = Math.min(2, devicePixelRatio);
  return (
    <div ref={box} className={styles.output}>
      <canvas
        ref={canvas}
        aria-label="Output"
        aria-hidden={isBackdrop}
        style={{ width: size[0], height: size[1] }}
        width={Math.max(1, Math.min(width, size[0] * dpr))}
        height={Math.max(1, Math.min(height, size[1] * dpr))}
        onPointerMove={move}
        onPointerDown={(e) => {
          move(e);
          e.currentTarget.setPointerCapture(e.pointerId);
          engine.sources.inputs.mouse.isDown = true;
          engine.sources.inputs.mouse.presses++;
        }}
        onLostPointerCapture={() => {
          engine.sources.inputs.mouse.isDown = false;
        }}
        onDoubleClick={onShow}
      />
      {!hasScreen && !isBackdrop && (
        <Text tone="muted" size="small" className={styles.noScreen}>
          Add a Screen node to see the result here.
        </Text>
      )}
      {!isShow && onShow && (
        <div className={styles.showButton}>
          <Tooltip content="Show it on the whole screen (F)">
            <Button size="small" circle aria-label="Show" onClick={onShow}>
              <MaximizeIcon />
            </Button>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
