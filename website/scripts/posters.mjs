/**
 * Takes the picture shown before the demo starts, once per theme, from the built demo.
 * Needs Playwright:  npm run build:site && node website/scripts/posters.mjs
 */
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const themes = await readdir(join(root, '../themes'));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

const browser = await chromium.launch();
try {
  for (const theme of themes) {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 860 },
      deviceScaleFactor: 1.5,
    });
    // The built files are served from disk, without a server.
    await page.route('http://site.test/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({
        body: await readFile(join(root, 'dist', path)),
        contentType: TYPES[extname(path)] ?? 'application/octet-stream',
      });
    });
    await page.goto(`http://site.test/demo/demo.html?theme=${theme}`);
    await page.waitForSelector('.view-line');
    await page.waitForSelector('.terminal-pane .xterm-rows');
    await page.waitForTimeout(500);
    await page.click('.terminal-pane .xterm');
    await page.keyboard.type('node hello.js\n');
    await page.waitForFunction(() =>
      document.querySelector('.xterm-rows')?.textContent.includes('all of it'),
    );
    await page.mouse.click(900, 200);
    await page.waitForTimeout(600);
    await page.screenshot({
      path: join(root, 'public/posters', `${theme}.jpg`),
      type: 'jpeg',
      quality: 82,
    });
    await page.close();
    console.log(theme);
  }
} finally {
  await browser.close();
}
