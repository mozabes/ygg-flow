import { Button, CloseIcon, Heading, SearchInput, Stack, Text } from '@mozabes/ygg-ui';
import { useMemo, useState } from 'react';
import { CATALOG, GROUPS, type NodeKind } from '../../nodes/catalog.ts';
import type { Saved } from './files.ts';
import { COLORS } from './graph/wires.ts';
import styles from './Library.module.css';

export const Swatch = ({ color }: { color: string }) => (
  <span className={styles.swatch} style={{ background: color }} />
);
export const colorOf = (kind: NodeKind) => COLORS[(kind.outputs[0] ?? kind.inputs[0])?.type ?? 'any'];
const has = (kind: NodeKind, words: string) =>
  words
    .toLowerCase()
    .split(/\s+/)
    .every((it) => `${kind.label} ${kind.about} ${kind.group}`.toLowerCase().includes(it));

/** All kinds of nodes. One can be pressed, or dragged onto the graph. */
export function Library({
  saved,
  onAdd,
  onAddSaved,
  onRemoveSaved,
}: {
  saved: Saved[];
  onAdd(kind: string): void;
  onAddSaved(it: Saved): void;
  onRemoveSaved(name: string): void;
}) {
  const [words, setWords] = useState('');
  const found = useMemo(() => CATALOG.filter((it) => has(it, words)), [words]);
  return (
    <nav className={styles.library} aria-label="Library">
      <div className={styles.search}>
        <SearchInput
          size="small"
          aria-label="Search the library"
          placeholder="Search nodes"
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      </div>
      <div className={styles.list}>
        {saved.length > 0 && !words && (
          <section>
            <Heading level={3} size="small">
              Yours
            </Heading>
            {saved.map((it) => (
              <div key={it.name} className={styles.saved}>
                <Button
                  size="small"
                  variant="text"
                  block
                  prefix={<Swatch color={COLORS.any} />}
                  className={styles.item}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/x-flow-saved', it.name)}
                  onClick={() => onAddSaved(it)}
                >
                  {it.name}
                </Button>
                <Button
                  size="small"
                  variant="neutral"
                  circle
                  aria-label={`Remove ${it.name} from the library`}
                  onClick={() => onRemoveSaved(it.name)}
                >
                  <CloseIcon />
                </Button>
              </div>
            ))}
          </section>
        )}
        {GROUPS.map((group) => {
          const kinds = found.filter((it) => it.group === group);
          return (
            kinds.length > 0 && (
              <section key={group}>
                <Heading level={3} size="small">
                  {group}
                </Heading>
                {kinds.map((it) => (
                  <Button
                    key={it.kind}
                    size="small"
                    variant="text"
                    block
                    prefix={<Swatch color={colorOf(it)} />}
                    className={styles.item}
                    title={it.about}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/x-flow-node', it.kind)}
                    onClick={() => onAdd(it.kind)}
                  >
                    {it.label}
                  </Button>
                ))}
              </section>
            )
          );
        })}
        {!found.length && (
          <Stack padding="medium">
            <Text size="small" tone="muted">
              Nothing is called that.
            </Text>
          </Stack>
        )}
      </div>
    </nav>
  );
}
