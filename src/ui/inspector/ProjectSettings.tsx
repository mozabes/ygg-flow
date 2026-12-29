import { Heading, NumberInput, Select, Stack, Text } from '@mozabes/ygg-ui';
import { useState } from 'react';
import { useStore } from '../../flow/store.ts';
import { ControlPanel } from '../Controls.tsx';
import { useSession } from '../session.ts';
import styles from './Inspector.module.css';

const SIZES: [string, number, number][] = [
  ['HD, 1280 × 720', 1280, 720],
  ['Full HD, 1920 × 1080', 1920, 1080],
  ['4K, 3840 × 2160', 3840, 2160],
  ['Square, 1080 × 1080', 1080, 1080],
  ['Phone, 1080 × 1920', 1080, 1920],
];

export function ProjectSettings() {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const known = SIZES.findIndex(([, w, h]) => w === flow.width && h === flow.height);
  const [isOwn, setIsOwn] = useState(false);
  const size = isOwn ? -1 : known;
  const resize = (to: { width?: number; height?: number }) => store.edit((it) => ({ ...it, ...to }), 'size');
  return (
    <Stack gap="xLarge" className={styles.panel}>
      <ControlPanel />
      <Heading level={2} size="medium">
        Project
      </Heading>
      <Select
        label="Size"
        value={String(size)}
        onChange={(e) => {
          const [, width, height] = SIZES[Number(e.target.value)] ?? [];
          setIsOwn(!width);
          if (width && height) store.edit((it) => ({ ...it, width, height }));
        }}
      >
        {SIZES.map(([name], i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
        <option value="-1">Your own size</option>
      </Select>
      {size < 0 && (
        <NumberInput
          label="Width"
          value={flow.width}
          min={16}
          max={7680}
          onChange={(width) => resize({ width: Math.round(width) })}
        />
      )}
      {size < 0 && (
        <NumberInput
          label="Height"
          value={flow.height}
          min={16}
          max={7680}
          onChange={(height) => resize({ height: Math.round(height) })}
        />
      )}
      <NumberInput
        label="Length, in seconds"
        scrub
        value={flow.length}
        min={1}
        max={3600}
        onChange={(length) => store.edit((it) => ({ ...it, length }), 'length')}
      />
      <Text tone="muted" size="small">
        Select a node to see its settings.
      </Text>
    </Stack>
  );
}
