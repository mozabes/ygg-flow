import { Text } from '@mozabes/ygg-ui';
import { memo } from 'react';
import * as edits from '../../flow/edits.ts';
import { REPEAT, isFold, kindOf, nameOf, outputType, portsOf, unskipped, type FlowNode } from '../../flow/types.ts';
import { CONTROLS, Control } from '../Controls.tsx';
import { Preview } from '../Preview.tsx';
import { useProblem, useSession } from '../session.ts';
import { COLORS, heightOf, type Nodes } from './wires.ts';
import styles from './Graph.module.css';

export type Side = 'input' | 'output';
/** For the graph to say which node is selected. */
export const idOf = (node: number) => `node-${node}`;

interface NodeProps {
  node: FlowNode;
  nodes: Nodes;
  isSelected: boolean;
  onPress(e: React.PointerEvent, id: number): void;
  onPort(e: React.PointerEvent, node: FlowNode, side: Side, index: number): void;
  fits: ((node: number, input: number) => boolean) | null;
}

/** Moving a node makes a new list of nodes, so this looks at what a node really shows. */
const isSameNode = (a: NodeProps, b: NodeProps) => {
  if (a.node !== b.node || a.isSelected !== b.isSelected || a.fits !== b.fits) return false;
  if (a.nodes === b.nodes) return true;
  const { outputs } = portsOf(a.nodes, a.node);
  return (
    !isFold(a.node) &&
    outputs.every(
      (it) =>
        outputType(a.nodes, { node: it.node, output: it.index }) ===
        outputType(b.nodes, { node: it.node, output: it.index }),
    )
  );
};

export const Node = memo(function Node({ node, nodes, isSelected, onPress, onPort, fits }: NodeProps) {
  const session = useSession();
  const { store } = session;
  const { inputs, outputs } = portsOf(nodes, node);
  const made = node.shows?.outputs[0] ?? { node: node.id, output: 0 };
  const type = session.typeOf(made.node, made.output);
  const kind = kindOf(node);
  const problem = useProblem(node.id);
  const seen = node.isSkipped ? unskipped(nodes, { node: node.id, output: 0 }) : made;
  return (
    <section
      id={idOf(node.id)}
      className={styles.node}
      data-node={node.id}
      data-selected={isSelected || undefined}
      data-group={isFold(node) || undefined}
      data-skipped={node.isSkipped || undefined}
      data-problem={problem ? '' : undefined}
      style={
        {
          transform: `translate(${node.x}px, ${node.y}px)`,
          width: edits.WIDTH,
          height: heightOf(nodes, node),
          '--node': COLORS[type],
        } as React.CSSProperties
      }
      aria-label={nameOf(node)}
      onPointerDown={(e) => onPress(e, node.id)}
      onDoubleClick={() => {
        if (isFold(node)) store.enter(node.id);
      }}
    >
      <header className={styles.title} data-driven={node.drives.length || undefined}>
        <span className={styles.name}>{nameOf(node)}</span>
        {node.isSkipped ? (
          <span className={styles.kind}>Skipped</span>
        ) : (
          node.name && !isFold(node) && <span className={styles.kind}>{kind.label}</span>
        )}
        {isFold(node) && (
          <span className={styles.kind}>
            {node.kind === REPEAT
              ? `${node.settings.count} times`
              : `${[...nodes.values()].filter((it) => it.within === node.id).length} nodes`}
          </span>
        )}
      </header>
      {edits.previewOf(node) > 0 && (
        <div className={styles.preview}>
          {problem ? (
            <div className={styles.problem}>
              <Text size="small">{problem}</Text>
            </div>
          ) : CONTROLS.has(node.kind) ? (
            <Control node={node} />
          ) : (
            <Preview
              node={seen?.node ?? node.id}
              output={seen?.output}
              viewer={node.id}
              type={type}
              label={`${nameOf(node)}, now`}
            />
          )}
        </div>
      )}
      {(['input', 'output'] as const).map((side) =>
        (side === 'input' ? inputs : outputs).map(({ port, node: owner, index }, i) => {
          const wireType = side === 'output' ? outputType(nodes, { node: owner, output: index }) : port.type;
          return (
            <div
              key={`${side}${i}`}
              className={styles.port}
              data-side={side}
              title={port.optional ? `${port.name} (can stay empty)` : port.name}
              data-owner={owner}
              {...(side === 'input' && { 'data-input': index })}
              data-fits={side === 'input' && fits ? fits(owner, index) : undefined}
              data-wired={side === 'output' || nodes.get(owner)?.inputs[index] ? '' : undefined}
              style={
                {
                  top: edits.HEADER + edits.previewOf(node) + i * edits.PORT,
                  height: edits.PORT,
                  '--port': COLORS[wireType],
                } as React.CSSProperties
              }
              onPointerDown={(e) => onPort(e, node, side, i)}
            >
              <span className={styles.portName}>{port.name}</span>
            </div>
          );
        }),
      )}
    </section>
  );
}, isSameNode);
