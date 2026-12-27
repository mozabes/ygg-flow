import '@mozabes/ygg-ui/styles';
import '@mozabes/ygg-charts/styles';
import './main.css';
import { EmptyState, ToastProvider } from '@mozabes/ygg-ui';
import { createRoot } from 'react-dom/client';
import { Engine } from './engine/engine.ts';
import { Store } from './flow/store.ts';
import { App } from './ui/App.tsx';
import * as files from './ui/files.ts';
import { Session, SessionProvider } from './ui/session.ts';

const root = createRoot(document.getElementById('root')!);
const sorry = (title: string, description: string) =>
  root.render(<EmptyState title={title} description={description} />);

async function open() {
  const examples = await files.examples();
  // `?example=` opens that one, and otherwise it is what was open last. The first time, it is Opal.
  const asked = new URLSearchParams(location.search).get('example');
  const last = asked ? null : await files.lastOpen();
  const flow = last?.flow ?? (await files.openExample(`${asked ?? 'opal'}.yggf`));
  const store = new Store();
  store.open(flow, last?.isSaved);
  const engine = await Engine.open(flow, './engine.wasm');
  if (!engine) return sorry('This browser has no WebGPU', 'ygg-flow draws with it. A recent Chrome or Edge has it.');
  engine.sound.setVolume(...files.lastVolume());
  const session = new Session(store, engine);
  Object.assign(window, { flow: session });
  void engine.gpu.device.lost.then((it) => {
    session.close();
    sorry('The graphics card stopped', `${it.message} Reload the page to go on. Your work is kept.`);
  });
  root.render(
    <ToastProvider>
      <SessionProvider value={session}>
        <App examples={examples} />
      </SessionProvider>
    </ToastProvider>,
  );
}
open().catch((error: Error) => sorry('ygg-flow couldn’t start', error.message));
