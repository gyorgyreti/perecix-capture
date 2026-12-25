// The Chrome extension: `npm run build:extension` makes extension/dist, which Chrome loads as it is.
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const at = (f: string) => resolve(import.meta.dirname, f);

export default defineConfig({
  root: import.meta.dirname,
  base: '/',
  plugins: [svelte({ configFile: '../svelte.config.js' })],
  build: {
    target: 'chrome120',
    outDir: at('dist'),
    emptyOutDir: true,
    modulePreload: false,
    rollupOptions: {
      input: { popup: at('popup.html'), editor: at('editor.html'), background: at('src/background.ts') },
      output: { entryFileNames: '[name].js', chunkFileNames: 'lib/[name]-[hash].js', assetFileNames: 'lib/[name]-[hash][extname]' },
    },
  },
});
