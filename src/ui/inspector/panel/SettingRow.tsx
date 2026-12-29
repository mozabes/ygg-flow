/** One line of a settings panel: the name on the left, and what changes it on the right. */
import { Tooltip, UndoIcon } from '@mozabes/ygg-ui';
import { useId, useState, type ReactNode } from 'react';
import styles from './Panel.module.css';

export function SettingRow({
  label,
  help,
  back,
  actions,
  isTall,
  children,
}: {
  label: string;
  /** Shown over the name, and below the row after a click on it. */
  help?: string;
  /** Given while the setting isn't what it is at first. */
  back?: { to: string; run(): void };
  /** Small buttons at the end of the row. */
  actions?: ReactNode;
  /** The control is below the name, as wide as the panel. */
  isTall?: boolean;
  /** Gets the id of the name, for `aria-labelledby`. */
  children(labelId: string): ReactNode;
}) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className={styles.row} data-tall={isTall || undefined} data-changed={!!back || undefined}>
      <div className={styles.name}>
        {back && (
          <span className={styles.back}>
            <Tooltip content={`Back to ${back.to}`}>
              <button /* ygg-allow: a mark in the margin */
                type="button"
                aria-label={`${label}: back to ${back.to}`}
                onClick={back.run}
              >
                <UndoIcon />
              </button>
            </Tooltip>
          </span>
        )}
        {help ? (
          <Tooltip content={isOpen ? '' : help} disabled={isOpen} placement="top-start">
            <button /* ygg-allow: the name itself */
              type="button"
              id={id}
              className={styles.asks}
              aria-expanded={isOpen}
              onClick={() => setIsOpen(!isOpen)}
            >
              {label}
            </button>
          </Tooltip>
        ) : (
          <span id={id}>{label}</span>
        )}
      </div>
      <div className={styles.control} data-wide={!actions || undefined}>
        {children(id)}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
      {help && isOpen && <p className={styles.help}>{help}</p>}
    </div>
  );
}
