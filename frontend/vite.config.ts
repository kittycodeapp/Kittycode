/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The themes live next to the frontend folder, at the repository root.
  server: { port: 1420, strictPort: true, fs: { allow: ['..'] } },
  worker: { format: 'es' },
  build: { target: ['es2022', 'safari16.4'], chunkSizeWarningLimit: 9000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
