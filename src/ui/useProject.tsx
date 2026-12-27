import { AlertDialog, useToast } from '@mozabes/ygg-ui';
import { useCallback, useEffect, useState } from 'react';
import { readFlow, type Flow } from '../flow/types.ts';
import { focusGraph } from './actions.ts';
import * as files from './files.ts';
import { useSession } from './session.ts';

export const isPreset = (it: File) => /\.milk$/i.test(it.name);

export function useComplain() {
  const { toast } = useToast();
  return useCallback(
    (title: string, error: unknown) => toast({ title, message: (error as Error).message, variant: 'danger' }),
    [toast],
  );
}

/** Opening, saving and keeping the project, and what it asks before one is lost. */
export function useProject() {
  const session = useSession();
  const { store } = session;
  const { toast } = useToast();
  const complain = useComplain();
  const [pending, setPending] = useState<(() => void) | null>(null);

  // What is open is kept, a moment after each change.
  useEffect(() => {
    let timer = 0;
    let last = store.flow;
    let wasSaved = store.isSaved;
    const stop = store.subscribe(() => {
      if (store.flow === last && store.isSaved === wasSaved) return;
      [last, wasSaved] = [store.flow, store.isSaved];
      clearTimeout(timer);
      timer = window.setTimeout(() => void files.keepOpen(store), 600);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [store]);

  const open = (flow: Flow) => {
    files.forgetHandle();
    store.open(flow);
    session.seek(0);
    void files.keepOpen(store);
    focusGraph();
  };
  /** Presets of MilkDrop. Several of them are one project that goes from one to the next. */
  const openPresets = async (list: File[]) => {
    const { readMilk, readMilks } = await import('../flow/milk.ts');
    const all = await Promise.all(
      list.map(async (it) => ({ name: it.name.replace(/\.milk$/i, ''), text: await it.text() })),
    );
    const { flow, missing } = all.length === 1 ? readMilk(all[0].name, all[0].text) : readMilks(all);
    open(flow);
    if (missing.length)
      toast({ title: 'Opened, but not all of it works here', message: missing.join('. '), variant: 'warning' });
  };
  /** A project, or presets. */
  const openFiles = async (list: File[]) => {
    const presets = list.filter(isPreset);
    try {
      if (presets.length) await openPresets(presets);
      else open(readFlow(await list[0].text()));
    } catch (error) {
      complain(presets.length ? 'That preset couldn’t be opened' : 'That file couldn’t be opened', error);
    }
  };
  const openExample = (file: string) =>
    files.openExample(file).then(open, (error) => complain('The example couldn’t be opened', error));
  const save = async (isNew = false) => {
    try {
      if (await files.save(store, isNew)) toast({ title: 'Saved', variant: 'success' });
    } catch (error) {
      complain('It couldn’t be saved', error);
    }
  };

  return {
    open,
    openFiles,
    openExample,
    save,
    /** Asks first if there is something that was never saved. */
    leave: (then: () => void) => (store.isSaved ? then() : setPending(() => then)),
    isAsking: !!pending,
    dialog: (
      <AlertDialog
        open={!!pending}
        label="Leave this project?"
        description="It isn’t saved to a file, and another one takes its place."
        confirmLabel="Leave it"
        variant="danger"
        onConfirm={() => {
          pending?.();
          setPending(null);
        }}
        onCancel={() => setPending(null)}
      />
    ),
  };
}

/** The groups that this browser keeps in the library. */
export function useSavedGroups() {
  const { store } = useSession();
  const { toast } = useToast();
  const complain = useComplain();
  const [saved, setSaved] = useState<files.Saved[]>([]);
  useEffect(() => {
    void files.savedGroups().then(setSaved);
  }, []);
  return {
    saved,
    remove: (name: string) => void files.removeGroup(name).then(setSaved),
    /** The group that is selected. */
    keep: () => {
      const [id] = store.selected;
      void files.saveGroup(store.flow, id).then(
        (all) => {
          setSaved(all);
          toast({ title: 'Kept in the library', variant: 'success' });
        },
        (error) => complain('It couldn’t be kept', error),
      );
    },
  };
}
