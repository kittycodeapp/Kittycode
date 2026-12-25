/**
 * Draws the pictures of the installers from the logo: two for the Windows setup program and the
 * background of the macOS disk image. Needs Playwright.
 *   node scripts/installer-art.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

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

/** Tells readers of a PNG how many pixels make an inch, so that a Retina picture is not huge. */
function withDensity(png, dpi) {
  const data = Buffer.alloc(9);
  data.writeUInt32BE(Math.round(dpi / 0.0254), 0);
  data.writeUInt32BE(Math.round(dpi / 0.0254), 4);
  data[8] = 1; // per metre
  const type = Buffer.from('pHYs');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  type.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length);
  // Right after the header chunk: 8 bytes of signature and 25 of IHDR.
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

// The window of the disk image, in points. The icons are placed by `bundle.macOS.dmg` in
// tauri.conf.json: keep both in step. The title bar takes some of the height.
const window = JSON.parse(await readFile(join(root, 'apps/desktop/src-tauri/tauri.conf.json')))
  .bundle.macOS.dmg;
const font = await readFile(
  join(root, 'node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2'),
);
const dmg = await page.evaluate(
  async ({ window, font }) => {
    const face = new FontFace('Brand', `url(data:font/woff2;base64,${font})`, {
      weight: '300 700',
    });
    document.fonts.add(await face.load());
    const { width, height } = window.windowSize;
    const canvas = Object.assign(document.createElement('canvas'), {
      width: width * 2,
      height: height * 2,
    });
    const g = canvas.getContext('2d');
    g.scale(2, 2);

    const back = g.createLinearGradient(0, 0, width, height);
    back.addColorStop(0, '#fff1f8');
    back.addColorStop(1, '#eee5ff');
    g.fillStyle = back;
    g.fillRect(0, 0, width, height);
    const glow = (x, y, radius, color) => {
      const light = g.createRadialGradient(x, y, 0, x, y, radius);
      light.addColorStop(0, color);
      light.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = light;
      g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    glow(60, 30, 220, 'rgba(255, 156, 203, 0.42)');
    glow(620, 380, 260, 'rgba(126, 103, 232, 0.3)');

    const sparkle = (x, y, size, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x, y - size);
      g.quadraticCurveTo(x + size * 0.18, y - size * 0.18, x + size, y);
      g.quadraticCurveTo(x + size * 0.18, y + size * 0.18, x, y + size);
      g.quadraticCurveTo(x - size * 0.18, y + size * 0.18, x - size, y);
      g.quadraticCurveTo(x - size * 0.18, y - size * 0.18, x, y - size);
      g.fill();
    };

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#3a1c52';
    g.font = '600 34px Brand';
    g.fillText('KittyCode', width / 2, 52);
    const half = g.measureText('KittyCode').width / 2;
    sparkle(width / 2 + half + 16, 38, 11, '#f0559f');
    sparkle(width / 2 - half - 14, 66, 6, '#8a63d8');

    // A cushion under each icon, and a tag under each name. The tag is of a middle shade, so
    // that Finder's black or white lettering can both be read on it.
    for (const { x, y } of [window.appPosition, window.applicationFolderPosition]) {
      g.save();
      g.shadowColor = 'rgba(106, 85, 224, 0.22)';
      g.shadowBlur = 26;
      g.shadowOffsetY = 10;
      g.fillStyle = 'rgba(255, 255, 255, 0.82)';
      g.beginPath();
      g.arc(x, y, 80, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.fillStyle = '#a577c6';
      g.beginPath();
      g.roundRect(x - 74, y + 66, 148, 28, 14);
      g.fill();
    }

    // Paw prints walk from the application to the folder.
    const paw = (x, y, size, alpha) => {
      g.save();
      g.translate(x, y);
      g.rotate(Math.PI / 2);
      g.globalAlpha = alpha;
      g.fillStyle = '#b457d6';
      g.beginPath();
      g.ellipse(0, size * 0.3, size * 0.55, size * 0.46, 0, 0, Math.PI * 2);
      g.fill();
      for (const [dx, dy] of [
        [-0.66, -0.16],
        [-0.24, -0.56],
        [0.24, -0.56],
        [0.66, -0.16],
      ]) {
        g.beginPath();
        g.ellipse(dx * size, dy * size, size * 0.18, size * 0.23, dx * 0.5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    };
    const from = window.appPosition.x + 98;
    const to = window.applicationFolderPosition.x - 102;
    const middle = window.appPosition.y;
    [0.4, 0.65, 0.9].forEach((alpha, i) =>
      paw(from + ((to - from - 12) * i) / 2, middle + (i % 2 ? -9 : 9), 13, alpha),
    );
    g.strokeStyle = '#b457d6';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(to + 6, middle - 9);
    g.lineTo(to + 15, middle);
    g.lineTo(to + 6, middle + 9);
    g.stroke();

    // The builds are not signed, so the first start needs a click in the system settings.
    g.fillStyle = '#6d4f86';
    g.font = '500 12.5px Brand';
    g.fillText('First start: System Settings → Privacy & Security → Open Anyway', width / 2, 338);
    g.fillText(
      'Erster Start: Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen',
      width / 2,
      358,
    );
    return canvas.toDataURL('image/png').split(',')[1];
  },
  { window, font: font.toString('base64') },
);
await writeFile(join(out, 'dmg-background.png'), withDensity(Buffer.from(dmg, 'base64'), 144));
await browser.close();
