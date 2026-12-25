/**
 * Takes one picture of every theme from the real application.
 *
 * Needs the debug build, `tauri-driver` and a display:
 *   npx tauri build --debug --no-bundle && node scripts/screenshots.mjs [directory] [--palette]
 */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { here, launch } from '../tests/e2e/harness.mjs';
import { Key } from '../tests/e2e/webdriver.mjs';

const args = process.argv.slice(2);
const withPalette = args.includes('--palette');
const target = resolve(
  args.find((a) => !a.startsWith('--')) ?? join(here, '../../assets/screenshots'),
);

// A home of its own, so that the pictures show a short prompt and nothing of this machine.
const home = await mkdtemp(join(tmpdir(), 'kittycode-shot-'));
await writeFile(join(home, '.profile'), "PS1='demo $ '\n");
await writeFile(join(home, '.bashrc'), "PS1='demo $ '\n");
process.env.RUSTUP_HOME ??= join(homedir(), '.rustup');
process.env.CARGO_HOME ??= join(homedir(), '.cargo');
process.env.HOME = home;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await launch();
const { driver } = app;
try {
  await mkdir(target, { recursive: true });
  await driver.waitForSelector('.activity-bar');
  await driver.click('.dialog button', 'Trust folder');
  await driver.click('.tree-row', 'src');
  await driver.click('.tree-row', 'main.rs');
  await driver.waitForSelector('.view-line');
  await driver.press(Key.Control, '`');
  await driver.waitForSelector('.terminal-pane .xterm');
  await driver.waitFor(
    `return document.querySelector('.xterm-rows')?.textContent.includes('demo')`,
  );
  await driver.type('cargo run -q');
  await driver.press(Key.Enter);
  await driver.waitFor(
    `return document.querySelector('.xterm-rows').textContent.includes('sum of squares')`,
    { timeout: 120000 },
  );
  // Give the language server time to finish, so that its hints are in the picture.
  await driver
    .waitFor(`return !document.querySelector('.status-bar')?.textContent.includes('Indexing')`, {
      timeout: 60000,
    })
    .catch(() => {});
  await sleep(6000);

  // Liquid Glass is computed, so it has no folder of its own.
  const themes = [...(await readdir(join(here, '../../themes'))), 'liquid-glass'];
  for (const id of themes) {
    // From the editor: in the terminal, Ctrl chords belong to the shell outside macOS.
    await driver.click('.view-line', 'fn sum_of_squares');
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Themes');
    await driver.waitForSelector(`.theme-card[data-theme-id="${id}"]`);
    await driver.execute(
      `document.querySelector(arguments[0]).scrollIntoView({ block: 'center' })`,
      `.theme-card[data-theme-id="${id}"]`,
    );
    await driver.click(`.theme-card[data-theme-id="${id}"]`);
    await driver.press(Key.Control, 'w');
    await driver.waitFor(`return !document.querySelector('.settings-page')`);
    // The cursor in the editor, where a person would have it.
    await driver.click('.view-line', 'fn sum_of_squares');
    if (withPalette) {
      await driver.press(Key.Control, Key.Shift, 'p');
      await driver.waitForSelector('.palette-row');
      // Narrowed down, the list leaves the code visible.
      await driver.type('theme');
    }
    await sleep(900);
    await driver.screenshot(join(target, `${id}.png`));
    if (withPalette) await driver.press(Key.Escape);
    console.log(id);
  }
} finally {
  await app.close();
  await rm(home, { recursive: true, force: true });
}
