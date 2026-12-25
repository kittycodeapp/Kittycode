/** Builds the browser demo of the interface, which the project website shows. */
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative, so that the site also works in a subfolder such as `/kittycode/`.
  base: './',
  server: { fs: { allow: ['..'] } },
  worker: { format: 'es' },
  build: {
    target: ['es2022', 'safari16.4'],
    chunkSizeWarningLimit: 9000,
    outDir: 'dist-demo',
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('demo.html', import.meta.url)) },
  },
});
