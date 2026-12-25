import { defineConfig } from 'vite';

export default defineConfig({
  // Relative, so that the site also works in a subfolder such as `/purrsmith/`.
  base: './',
  // Themes, screenshots and the version number live next to this folder.
  server: { fs: { allow: ['..'] } },
  build: { target: ['es2022', 'safari16.4'] },
});
