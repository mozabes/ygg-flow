import { Button, Dialog, Progress, Stack, Text, useToast } from '@mozabes/ygg-ui';
import { useState } from 'react';
import { record } from '../engine/record.ts';
import * as files from './files.ts';
import { useSession } from './session.ts';
import { useComplain } from './useProject.tsx';

/** Making a video, which takes over the frames until it is done. */
export function useRecording() {
  const session = useSession();
  const { store, engine } = session;
  const { toast } = useToast();
  const complain = useComplain();
  const [now, setNow] = useState<{ share: number; stop: AbortController } | null>(null);
  const stop = () => now?.stop.abort();

  const start = async (id: number) => {
    const node = store.node(id)!;
    const stop = new AbortController();
    setNow({ share: 0, stop });
    session.pause(true);
    try {
      const tell = (share: number) => setNow((old) => old && { ...old, share });
      files.downloadVideo(store.flow, await record(engine, store.flow, node, tell, stop.signal));
      toast({ title: 'The video is ready', message: 'It is in your downloads.', variant: 'success' });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') complain('It couldn’t be recorded', error);
    } finally {
      session.pause(false);
      setNow(null);
    }
  };

  return {
    start,
    isRecording: !!now,
    dialog: (
      <Dialog
        open={!!now}
        label="Recording"
        onClose={stop}
        closeOnBackdrop={false}
        footer={<Button onClick={stop}>Stop</Button>}
      >
        <Stack gap="large">
          <Progress label="Recorded" value={(now?.share ?? 0) * 100} />
          <Text tone="muted" size="small">
            Every frame is drawn in turn, so nothing is skipped. Keep this tab open.
          </Text>
        </Stack>
      </Dialog>
    ),
  };
}
