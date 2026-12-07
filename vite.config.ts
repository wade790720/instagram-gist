import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      // brand.css is a shared copy that loads Inter. This app's font is Geist, so it loads that instead.
      '@fontsource-variable/inter': '@fontsource-variable/geist',
    },
  },
  build: {
    target: 'chrome116',
    rollupOptions: {
      input: { app: 'app.html', background: 'src/background.ts' },
      // manifest.json names the service worker by a fixed path.
      output: { entryFileNames: c => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
    },
  },
});
