/**
 * Draws the pictures the application shows in Discord: every language's logo in the colours of
 * every built in theme, on a tile shaped like a cat's head. Run after changing themes or
 * languages:  node website/scripts/discord-icons.mjs
 *
 * The logo shapes come from Simple Icons (CC0). The marks themselves belong to their owners.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const icons = require('simple-icons');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'public/discord');

/** Language id of the editor, then the Simple Icons name or the letters to draw instead. */
const LANGUAGES = {
  plaintext: 'Aa',
  rust: icons.siRust,
  typescript: icons.siTypescript,
  javascript: icons.siJavascript,
  json: icons.siJson,
  html: icons.siHtml5,
  css: icons.siCss,
  scss: icons.siSass,
  less: icons.siLess,
  python: icons.siPython,
  markdown: icons.siMarkdown,
  yaml: icons.siYaml,
  toml: icons.siToml,
  c: icons.siC,
  cpp: icons.siCplusplus,
  go: icons.siGo,
  shell: icons.siGnubash,
  xml: icons.siXml,
  sql: 'SQL',
};

const HEAD =
  'M38 26C45 20 55 22 63 29L90 52C102 48 115 46 128 46S154 48 166 52L193 29C201 22 211 20 218 26' +
  'C224 33 225 44 224 55L219 101C228 115 233 132 233 148C233 208 184 240 128 240S23 208 23 148' +
  'C23 132 28 115 37 101L32 55C31 44 32 33 38 26Z';

/** Eyes like a text cursor, as in the application's icon. */
function face(color) {
  const eye = (x) =>
    `<path d="M${x - 13} 108h26M${x - 13} 164h26M${x} 108v56" stroke="${color}" ` +
    'stroke-width="12" stroke-linecap="round" fill="none"/>';
  return `${eye(90)}${eye(166)}
    <path d="M118 182h20l-10 12z" fill="${color}" stroke="${color}" stroke-width="6"
      stroke-linejoin="round"/>
    <path d="M128 196c-2 12-16 14-24 6M128 196c2 12 16 14 24 6" stroke="${color}"
      stroke-width="8" stroke-linecap="round" fill="none"/>`;
}

function mark(content, color) {
  if (content === null) return face(color);
  if (typeof content === 'string') {
    const size = content.length > 2 ? 62 : 84;
    return `<text x="128" y="148" text-anchor="middle" dominant-baseline="central"
      font-family="Mark" font-weight="800" font-size="${size}" fill="${color}">${content}</text>`;
  }
  // Simple Icons draws on a grid of 24.
  return `<path transform="translate(68 88) scale(5)" fill="${color}" d="${content.path}"/>`;
}

function picture(theme, content) {
  // The editor colour may be translucent; the tile is not.
  const tile = theme.colors.editor.slice(0, 7);
  const accent = theme.colors.accent.slice(0, 7);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <path d="${HEAD}" fill="${tile}" stroke="${accent}" stroke-width="10" stroke-linejoin="round"/>
    <path d="M46 40L73 62L49 86ZM210 40L183 62L207 86Z" fill="${accent}" opacity="0.4"/>
    ${mark(content, accent)}
  </svg>`;
}

const font = await readFile(
  require.resolve('@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2'),
);
const style = `<style>
  @font-face { font-family: Mark; font-weight: 100 800;
    src: url(data:font/woff2;base64,${font.toString('base64')}); }
  body { margin: 0 } svg { display: block }
</style>`;

const themes = join(root, '../themes');
await rm(output, { recursive: true, force: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  for (const name of await readdir(themes)) {
    const theme = JSON.parse(await readFile(join(themes, name, 'theme.json'), 'utf8'));
    await mkdir(join(output, theme.id), { recursive: true });
    for (const [language, content] of Object.entries({ ...LANGUAGES, kittycode: null })) {
      await page.setContent(style + picture(theme, content));
      await page.evaluate(() => document.fonts.ready);
      await writeFile(
        join(output, theme.id, `${language}.png`),
        await page.screenshot({ omitBackground: true }),
      );
    }
    console.log(theme.id);
  }
} finally {
  await browser.close();
}
