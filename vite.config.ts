import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // The landing page is at /, and the editor at /editor/.
  build: { rollupOptions: { input: { landing: 'index.html', editor: 'editor/index.html' } } },
  plugins: [react()],
  // The player finds its wasm beside its JavaScript, which the dev server's bundling would break.
  optimizeDeps: { exclude: ['ygg-animation-rattle', '@mediapipe/tasks-vision'] },
  worker: { format: 'es' },
  // Some code comes from the repos beside this folder.
  server: { port: 5206, strictPort: true, host: '127.0.0.1', fs: { allow: ['..'] } },
});
