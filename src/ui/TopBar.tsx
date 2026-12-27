import {
  Button,
  EditableText,
  EyeIcon,
  EyeOffIcon,
  Heading,
  Menubar,
  MenuIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  Stack,
  Text,
  Tooltip,
  type MenubarMenu,
} from '@mozabes/ygg-ui';
import { useStore } from '../flow/store.ts';
import type { Action, Actions } from './actions.ts';
import { useSession } from './session.ts';
import styles from './App.module.css';

export function TopBar({
  actions,
  menus,
  isPhone,
  onMenu,
  onExamples,
}: {
  actions: Actions;
  menus: MenubarMenu[];
  isPhone: boolean;
  onMenu(): void;
  onExamples(): void;
}) {
  return (
    <header className={styles.top}>
      {isPhone ? (
        <Button size="small" variant="neutral" circle aria-label="Menu" onClick={onMenu}>
          <MenuIcon />
        </Button>
      ) : (
        <div className={styles.start}>
          <Button size="small" variant="neutral" href="/" aria-label="ygg-flow, the front page" className={styles.home}>
            <img src="./icon.svg" alt="" />
          </Button>
          <Menubar menus={menus} aria-label="Menus" className={styles.menus} />
          <Button size="small" variant="neutral" className={styles.examplesButton} onClick={onExamples}>
            Examples
          </Button>
        </div>
      )}
      <ProjectName isPhone={isPhone} />
      <div className={styles.end}>
        {!isPhone && <PanelButtons actions={actions} />}
        <Tooltip content="On the whole screen (F)">
          <Button size="small" variant="primary" onClick={actions.show.run}>
            Show
          </Button>
        </Tooltip>
      </div>
    </header>
  );
}

function ProjectName({ isPhone }: { isPhone: boolean }) {
  const { store } = useSession();
  const name = useStore(store, (it) => it.flow.name);
  const isSaved = useStore(store, (it) => it.isSaved);
  return (
    <div className={styles.projectName}>
      <Heading level={1} size="small">
        <EditableText
          label="Project name"
          value={name}
          required
          onChange={(to) => store.edit((it) => ({ ...it, name: to }))}
        />
      </Heading>
      {!isSaved && !isPhone && (
        <Text as="span" size="xSmall" tone="muted">
          Not saved to a file
        </Text>
      )}
    </div>
  );
}

function PanelButtons({ actions }: { actions: Actions }) {
  const button = (it: Action, tip: string, icon: React.ReactNode) => (
    <Tooltip content={tip}>
      <Button size="small" variant="neutral" circle aria-label={it.label} aria-pressed={it.isOn} onClick={it.run}>
        {icon}
      </Button>
    </Tooltip>
  );
  const { library, timeline, settings, previews } = actions;
  const panel = (it: Action, key: string, icon: React.ReactNode) =>
    button(it, `${it.isOn ? 'Close' : 'Open'}: ${it.label.toLowerCase()} (${key})`, icon);
  return (
    <Stack direction="row" gap="small" align="center" className={styles.panels}>
      {panel(library, '[', <PanelLeftIcon />)}
      {panel(timeline, 'T', <PanelBottomIcon />)}
      {panel(settings, ']', <PanelRightIcon />)}
      {button(
        previews,
        `${previews.isOn ? 'Hide' : 'Show'} all previews (Shift+V)`,
        previews.isOn ? <EyeIcon /> : <EyeOffIcon />,
      )}
    </Stack>
  );
}
