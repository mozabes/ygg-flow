import { Button, Icon, Range, Stack, Tooltip } from '@mozabes/ygg-ui';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { BLOCK } from '../../engine/page/sound.ts';
import { RATE } from '../../engine/sound.ts';
import { keepVolume } from '../files.ts';
import { useSession, useSlow } from '../session.ts';
import styles from './Timeline.module.css';

/** How loud it is here. Speaker's own volume belongs to the project. */
export function Volume() {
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

export const Waveform = memo(function Waveform({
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
  const isThere = useSlow(useCallback((it) => it.engine.sound.drawingOf(node)?.length ?? 0, [node]));
  useEffect(() => {
    const it = canvas.current!;
    const sound = session.engine.sound.drawingOf(node);
    const w = (it.width = Math.min(4000, Math.max(1, Math.round(width))));
    const h = (it.height = 26);
    const context = it.getContext('2d')!;
    context.clearRect(0, 0, w, h);
    if (!sound) return;
    context.fillStyle = getComputedStyle(it).color;
    const { loudest } = sound;
    const per = (seconds * RATE) / BLOCK / w;
    for (let x = 0; x < w; x++) {
      let most = 0;
      for (let i = Math.floor(x * per); i < (x + 1) * per; i++) most = Math.max(most, loudest[i % loudest.length]);
      const tall = Math.max(1, Math.min(1, most) * h);
      context.fillRect(x, (h - tall) / 2, 1, tall);
    }
  }, [session, node, file, width, seconds, isThere]);
  return <canvas ref={canvas} aria-hidden="true" />;
});
