/** A number to drag or type. Where it is a share, from 0 or -1 to 1, the field is filled that far. */
import { NumberInput } from '@mozabes/ygg-ui';
import { useState } from 'react';
import { dragStep, isShare } from './drag.ts';
import styles from './Panel.module.css';

export interface NumberFieldProps {
  labelId: string;
  value: number;
  /** How far it is filled, if that isn't the value: what a signal makes of it now. */
  now?: number;
  /** What it is at first, which tells how fast a drag should go. */
  first: number;
  min: number;
  max: number;
  step: number;
  onChange(to: number): void;
}

export function NumberField({ labelId, value, now = value, first, min, max, step, onChange }: NumberFieldProps) {
  // Keys move the value while the timeline plays, which shouldn't take away what is being typed.
  const [held, setHeld] = useState<number | null>(null);
  const share = (it: number) => ((Math.min(max, Math.max(min, it)) - min) / (max - min)) * 100;
  const [from, to] = [share(0), share(now)];
  return (
    <div className={styles.number}>
      {isShare(min, max) && (
        <i style={{ insetInlineStart: `${Math.min(from, to)}%`, inlineSize: `${Math.abs(to - from)}%` }} />
      )}
      <NumberInput
        size="small"
        aria-labelledby={labelId}
        scrub
        scrubStep={dragStep({ first, min, max, step })}
        value={held ?? value}
        min={min}
        max={max}
        step={step}
        onFocus={() => setHeld(value)}
        onBlur={() => setHeld(null)}
        onChange={(it) => {
          if (held !== null) setHeld(it);
          onChange(it);
        }}
      />
    </div>
  );
}
