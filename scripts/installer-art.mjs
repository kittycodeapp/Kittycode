/**
 * Draws the two pictures of the Windows installer from the logo. Needs Playwright.
 *   node scripts/installer-art.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logo = await readFile(join(root, 'assets/logos/kittycode-icon.svg'), 'utf8');
const out = join(root, 'apps/desktop/src-tauri/installer');

/** A 24 bit bitmap, the kind NSIS reads. */
function bitmap(width, height, rgba) {
  const stride = Math.ceil((width * 3) / 4) * 4;
  const file = Buffer.alloc(54 + stride * height);
  file.write('BM');
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      // Rows are stored from the bottom up, colors as blue, green, red.
      const to = 54 + (height - 1 - y) * stride + x * 3;
      file[to] = rgba[from + 2];
      file[to + 1] = rgba[from + 1];
      file[to + 2] = rgba[from];
    }
  return file;
}

const pictures = {
  // Top right of the inner pages, on white.
  header: { width: 150, height: 57, paint: 'header' },
  // Left side of the first and last page.
  sidebar: { width: 164, height: 314, paint: 'sidebar' },
};

const browser = await chromium.launch();
const page = await browser.newPage();
await mkdir(out, { recursive: true });
for (const [name, { width, height, paint }] of Object.entries(pictures)) {
  const pixels = await page.evaluate(
    async ({ width, height, paint, logo }) => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(logo)}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const g = canvas.getContext('2d');
      const font = (size, weight) => `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
      if (paint === 'header') {
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, width, height);
        g.drawImage(image, 2, 3, 52, 52);
        g.fillStyle = '#3a1c52';
        g.font = font(17, 700);
        g.textBaseline = 'middle';
        g.fillText('KittyCode', 58, 29);
      } else {
        const back = g.createLinearGradient(0, 0, width, height);
        back.addColorStop(0, '#2a1440');
        back.addColorStop(1, '#5b2a6e');
        g.fillStyle = back;
        g.fillRect(0, 0, width, height);
        g.drawImage(image, 12, 34, 140, 140);
        g.textAlign = 'center';
        g.fillStyle = '#ffffff';
        g.font = font(24, 700);
        g.fillText('KittyCode', width / 2, 208);
        g.fillStyle = '#e9c9f2';
        g.font = font(12, 400);
        g.fillText('A cozy IDE', width / 2, 230);
      }
      return [...g.getImageData(0, 0, width, height).data];
    },
    { width, height, paint, logo },
  );
  await writeFile(join(out, `${name}.bmp`), bitmap(width, height, pixels));
}
await browser.close();
