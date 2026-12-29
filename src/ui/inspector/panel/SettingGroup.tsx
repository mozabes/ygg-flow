/** Settings that belong together, under a heading that closes them. It stays closed the next time. */
import { ChevronDownIcon } from '@mozabes/ygg-ui';
import { useId, useState, type ReactNode } from 'react';
import styles from './Panel.module.css';

const KEY = 'ygg-flow.closed-settings';

function closedOnes(): string[] {
  try {
    const it: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(it) ? it.map(String) : [];
  } catch {
    return [];
  }
}

export function SettingGroup({
  id,
  title,
  changed,
  children,
}: {
  /** What it is remembered by. */
  id: string;
  title: string;
  /** How many of its settings aren't what they are at first. */
  changed: number;
  children: ReactNode;
}) {
  const body = useId();
  const [isOpen, setIsOpen] = useState(() => !closedOnes().includes(id));
  const toggle = () => {
    const others = closedOnes().filter((it) => it !== id);
    try {
      localStorage.setItem(KEY, JSON.stringify(isOpen ? [...others, id] : others));
    } catch {
      // Without storage, it is only for now.
    }
    setIsOpen(!isOpen);
  };
  return (
    <section className={styles.group}>
      <h3>
        <button /* ygg-allow: a heading that closes what is below it */
          type="button"
          className={styles.heading}
          aria-expanded={isOpen}
          aria-controls={isOpen ? body : undefined}
          onClick={toggle}
        >
          <span>{title}</span>
          {changed > 0 && <small>{changed} changed</small>}
          <ChevronDownIcon />
        </button>
      </h3>
      {isOpen && (
        <div id={body} className={styles.rows}>
          {children}
        </div>
      )}
    </section>
  );
}
