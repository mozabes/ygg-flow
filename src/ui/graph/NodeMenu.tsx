import { Menu, MenuDivider, MenuItem, MenuLabel } from '@mozabes/ygg-ui';
import { useStore } from '../../flow/store.ts';
import { REPEAT, isFold } from '../../flow/types.ts';
import { shortcutOf, type Actions } from '../actions.ts';
import { useSession } from '../session.ts';

type Name = 'copy' | 'duplicate' | 'group' | 'ungroup' | 'repeat' | 'skip' | 'preview' | 'remove' | 'keep';

/** What can be done with the nodes that are selected. */
export function NodeMenu({ actions }: { actions: Pick<Actions, Name> }) {
  const { store } = useSession();
  const selected = useStore(store, (it) => it.selected);
  if (!selected.size)
    return (
      <Menu>
        <MenuLabel>Select a node first</MenuLabel>
      </Menu>
    );
  const all = [...selected].map((id) => store.node(id));
  const only = all.length === 1 ? all[0] : undefined;
  const isGroup = !!only && isFold(only);
  const item = (name: Name, label = actions[name].label) => (
    <MenuItem danger={name === 'remove'} shortcut={shortcutOf(actions[name])} onSelect={actions[name].run}>
      {label}
    </MenuItem>
  );
  return (
    <Menu>
      {item('copy')}
      {item('duplicate')}
      {!isGroup && item('skip', all.every((it) => it?.isSkipped) ? 'Don’t skip' : 'Skip')}
      {item('preview', all.every((it) => it?.hidesPreview) ? 'Show preview' : 'Hide preview')}
      <MenuDivider />
      {item(isGroup ? 'ungroup' : 'group')}
      {item('repeat', only?.kind === REPEAT ? 'Don’t repeat' : 'Repeat')}
      {isGroup && item('keep')}
      <MenuDivider />
      {item('remove')}
    </Menu>
  );
}
