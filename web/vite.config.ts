import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@antigravity-space/shared': resolve(__dirname, '../shared/src/index.ts'),
      '@daily-space/core/browser': resolve(__dirname, '../space-core/src/browser.ts'),
      '@daily-space/core/schema': resolve(__dirname, '../space-core/src/schema.ts'),
      '@daily-space/core/schedule': resolve(__dirname, '../space-core/src/schedule.ts'),
      '@daily-space/core': resolve(__dirname, '../space-core/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:4177',
        ws: true,
      },
      '/api': {
        target: 'http://127.0.0.1:4177',
      },
      '/uploads': {
        target: 'http://127.0.0.1:4177',
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
