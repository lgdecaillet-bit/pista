import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

export default defineConfig({
  main: {
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts') } } },
  },
  preload: {
    build: { rollupOptions: { input: { overlay: resolve('src/preload/overlay.ts'), engine: resolve('src/preload/engine.ts'), welcome: resolve('src/preload/welcome.ts') } } },
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          overlay: resolve('src/renderer/overlay.html'),
          engine: resolve('src/renderer/engine.html'),
          welcome: resolve('src/renderer/welcome.html'),
        },
      },
    },
  },
});
