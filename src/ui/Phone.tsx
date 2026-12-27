/** What a phone has in place of the menus at the top and the settings on the side. */
import {
  Button,
  CloseIcon,
  Drawer,
  Dropdown,
  Menu,
  MenuItem,
  MenuLabel,
  Sheet,
  Stack,
  type MenubarMenu,
} from '@mozabes/ygg-ui';
import type { ReactNode, Ref } from 'react';
import styles from './App.module.css';

/** The words that are different here, and what a phone has no use for. */
const WORDS: Record<string, string> = { 'Output and settings': 'Settings' };
const WITHOUT = ['Keys', 'Output in its own window'];

/** The menus in one list, where those inside of others have their own heading. */
const flat = (menus: MenubarMenu[]) =>
  menus.flatMap(({ label, items }) => [
    { label, items: items.filter((it) => !it.items && !WITHOUT.includes(String(it.label))) },
    ...items.flatMap((it) => (it.items ? [{ label: it.label, items: it.items }] : [])),
  ]);

export function PhoneMenu({
  open,
  onClose,
  menus,
  onExamples,
}: {
  open: boolean;
  onClose(): void;
  menus: MenubarMenu[];
  onExamples(): void;
}) {
  const pick = (then?: () => void) => () => {
    onClose();
    then?.();
  };
  return (
    <Drawer open={open} onClose={onClose} placement="start" label="Menu" flush>
      <Menu className={styles.menuList}>
        <MenuItem onSelect={pick(onExamples)}>Examples</MenuItem>
        {flat(menus).map((menu) => (
          <section key={String(menu.label)}>
            <MenuLabel>{menu.label}</MenuLabel>
            {menu.items.map((it) => (
              <MenuItem
                key={String(it.label)}
                disabled={it.disabled}
                checked={it.checked}
                onSelect={pick(() => it.onClick?.())}
              >
                {WORDS[String(it.label)] ?? it.label}
              </MenuItem>
            ))}
          </section>
        ))}
      </Menu>
    </Drawer>
  );
}

export function PhoneSettings({
  ref,
  open,
  onClose,
  menu,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  open: boolean;
  onClose(): void;
  /** What can be done with the node, if one is selected. */
  menu: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sheet ref={ref} open={open} side="bottom" label="Settings" className={styles.sheet}>
      <Stack direction="row" justify="between" align="center" className={styles.sheetBar}>
        {menu ? <Dropdown trigger={<Button size="small">Actions</Button>}>{menu}</Dropdown> : <span />}
        <Button size="small" variant="neutral" circle aria-label="Close the settings" onClick={onClose}>
          <CloseIcon />
        </Button>
      </Stack>
      <div className={styles.sheetBody}>{children}</div>
    </Sheet>
  );
}
