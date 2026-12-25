/** Every window has its own page, so what changes in one has to reach the others. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { here, launch } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
let first;
let second;
const long = { timeout: 90000 };
const settingsFile = () => join(app.home, 'config/settings.json');

const theme = (id) =>
  driver.waitFor(`return document.documentElement.dataset.theme === arguments[0]`, {
    args: [id],
    what: `the theme ${id}`,
  });

async function openSettings(category) {
  await driver.press(Key.Control, ',');
  await driver.waitForSelector('.settings-page');
  await driver.click('.settings-page nav button', category);
}

async function paletteOffers(title) {
  await driver.press(Key.Control, Key.Shift, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(title);
  await driver.waitFor(`return !!document.querySelector('.palette-row, .palette .empty')`);
  const offered = await driver.execute(`return !document.querySelector('.palette .empty')`);
  await driver.press(Key.Escape);
  await driver.waitFor(`return !document.querySelector('.palette')`);
  return offered;
}

describe('several windows', () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.activity-bar');
    await driver.click('.dialog button', 'Browse without trust');
    await driver.execute(
      `const invoke = window.__TAURI_INTERNALS__.invoke;
       return invoke('ext_install', { source: arguments[0] })
         .then(() => invoke('ext_set_enabled', { id: 'examples.text-tools', enabled: true }))`,
      resolve(here, '../../examples/extensions/text-tools'),
    );
    await driver.press(Key.Control, Key.Shift, 'x');
    await driver.click('button[aria-label="Refresh"]');
    await driver.waitForSelector('[data-extension="examples.text-tools"]');

    [first] = await driver.windows();
    await driver.press(Key.Control, Key.Shift, 'n');
    const end = Date.now() + 20000;
    while (!second) {
      second = (await driver.windows()).find((handle) => handle !== first);
      assert.ok(Date.now() < end, 'no second window');
      await new Promise((r) => setTimeout(r, 200));
    }
    await driver.switchTo(second);
    await driver.waitForSelector('.activity-bar');
  });
  after(async () => {
    await app?.close();
  });

  it('stops an extension everywhere when it is disabled in one window', long, async () => {
    await driver.switchTo(first);
    assert.equal(await paletteOffers('Sort Selected Lines'), true);

    await driver.switchTo(second);
    await driver.press(Key.Control, Key.Shift, 'x');
    await driver.click('[data-extension="examples.text-tools"] button[aria-label^="Manage"]');
    await driver.click('.context-menu button', 'Disable');
    await driver.switchTo(first);
    await driver.waitForSelector('[data-extension="examples.text-tools"][data-enabled="false"]');
    assert.equal(await paletteOffers('Sort Selected Lines'), false);
  });

  it('shares settings, so that no window overwrites what another one set', long, async () => {
    await driver.switchTo(second);
    await openSettings('Themes');
    await driver.click('.theme-card[data-theme-id="sakura"]');
    await driver.switchTo(first);
    await theme('sakura');

    await openSettings('Files');
    await driver.click('[id="setting-files.trimTrailingWhitespace"]');
    await driver.switchTo(second);
    await openSettings('Themes');
    await driver.click('.theme-card[data-theme-id="white"]');
    await driver.switchTo(first);
    await theme('white');
    const saved = JSON.parse(await readFile(settingsFile(), 'utf8'));
    assert.equal(saved['files.trimTrailingWhitespace'], true);
    assert.equal(saved['workbench.colorTheme'], 'white');
  });

  it('applies a settings file edited by hand, and keeps the edit', long, async () => {
    // Written from outside the app: the next change in the app must not undo it.
    const saved = JSON.parse(await readFile(settingsFile(), 'utf8'));
    await writeFile(settingsFile(), JSON.stringify({ ...saved, 'editor.fontSize': 19 }));
    await driver.switchTo(first);
    await openSettings('Themes');
    await driver.click('.theme-card[data-theme-id="lavender"]');
    await theme('lavender');
    const after = JSON.parse(await readFile(settingsFile(), 'utf8'));
    assert.equal(after['editor.fontSize'], 19);

    // Saved in the editor: applied without restarting.
    await openSettings('Advanced');
    await driver.click('.settings-page button', 'Open settings.json');
    await driver.waitFor(
      `return document.querySelector('.tab.active')?.textContent.includes('settings.json')`,
    );
    await driver.waitForSelector('.view-line');
    await driver.press(Key.Control, 'a');
    // Typing a bracket over a selection would wrap it instead of replacing it.
    await driver.press(Key.Delete);
    await driver.type('{"workbench.colorTheme": "midnight"}');
    await driver.press(Key.Control, 's');
    await theme('midnight');
    await driver.switchTo(second);
    await theme('midnight');
  });
});
