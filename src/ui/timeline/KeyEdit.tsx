import { Button, NumberInput, Select, Stack, Text, TrashIcon } from '@mozabes/ygg-ui';
import { useEffect, useEffectEvent } from 'react';
import * as edits from '../../flow/edits.ts';
import { EASES, nameOf, settingOf, type Ease, type FlowNode, type Key } from '../../flow/types.ts';
import { useSession } from '../session.ts';
import type { Chosen } from './Lanes.tsx';
import styles from './Timeline.module.css';

/** The value of the key that was picked, and how it goes on from there. */
export function KeyEdit({
  node,
  chosen: { key, time },
  onChoose,
}: {
  node: FlowNode;
  chosen: Chosen;
  onChoose(it: Chosen | null): void;
}) {
  const { store } = useSession();
  const now = edits.keyAt(node, key, time)!;
  const change = (to: Partial<Key>) =>
    store.edit((it) => edits.setKey(it, node.id, key, { ...now, ...to }, time), 'key');
  const remove = () => {
    store.edit((it) => edits.removeKey(it, node.id, key, time));
    onChoose(null);
  };
  const press = useEffectEvent((e: KeyboardEvent) => {
    const isTyping = (e.target as Element).closest('input, textarea, [contenteditable]');
    if ((e.key !== 'Delete' && e.key !== 'Backspace') || isTyping) return;
    e.stopImmediatePropagation();
    remove();
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => press(e);
    addEventListener('keydown', listen, { capture: true });
    return () => removeEventListener('keydown', listen, { capture: true });
  }, []);
  return (
    <Stack direction="row" gap="small" align="center" className={styles.keyEdit} data-keep>
      <Text as="span" size="small" tone="muted">
        {nameOf(node)}, {settingOf(node, key)?.label.toLowerCase()}
      </Text>
      <NumberInput
        size="small"
        aria-label="Value"
        scrub
        value={now.value}
        step={0.01}
        onChange={(value) => change({ value })}
      />
      <Select
        size="small"
        inline
        aria-label="How it goes on"
        value={now.ease}
        onChange={(e) => change({ ease: e.target.value as Ease })}
      >
        {EASES.map((it) => (
          <option key={it} value={it}>
            {it[0].toUpperCase() + it.slice(1)}
          </option>
        ))}
      </Select>
      <Button size="small" variant="neutral" circle aria-label="Delete the key" onClick={remove}>
        <TrashIcon />
      </Button>
    </Stack>
  );
}
