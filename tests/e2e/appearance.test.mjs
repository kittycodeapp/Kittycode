/** Themes, Liquid Glass and the icon choices, in the real application. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { eventually, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;

const settings = async () =>
  JSON.parse(await readFile(join(app.home, 'config/settings.json'), 'utf8'));
const root = (expression) => driver.execute(`return document.documentElement.${expression}`);
const accent = () =>
  driver.execute(`return document.documentElement.style.getPropertyValue('--color-accent')`);
const saved = (key, value) =>
  eventually(async () => assert.equal((await settings())[key], value), `${key} saved`);
const openThemesPage = async () => {
  await driver.press(Key.Control, ',');
  await driver.waitForSelector('.settings-page');
  await driver.click('.settings-page nav button', 'Themes');
  await driver.waitForSelector('.icon-gallery');
};
const pickTheme = async () => {
  await driver.click('button[aria-label="Color theme"]');
  await driver.waitFor(
    `return document.querySelector('.palette .field')?.placeholder.includes('color theme')`,
  );
  await driver.type('liquid');
  await driver.press(Key.Enter);
  await driver.waitFor(
    `return document.querySelector('.palette .field')?.placeholder.includes('choose a color')`,
  );
};

describe('appearance', { concurrency: false }, () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Trust folder');
    await driver.click('.tree-row', 'src');
    await driver.waitForSelector('.tree-row[data-path$="main.rs"]');
  });
  after(async () => app?.close());
  afterEach(async (t) => {
    if (t.passed === false)
      await driver.screenshot(join(output, `failed-${t.name.replace(/\W+/g, '-')}.png`));
  });

  it('changes the icons of files and folders', async () => {
    const logo = `return !!document.querySelector('.tree-row[data-path$="main.rs"] svg.logo')`;
    const folder = `return !!document.querySelector('.tree-row[data-path$="src"] .folder-icon')`;
    assert.equal(await driver.execute(logo), false);
    assert.equal(await driver.execute(folder), false);
    await openThemesPage();
    await driver.click('[data-icons="logos"]');
    await driver.click('[data-icons="cat"]');
    await driver.waitFor(logo);
    await driver.waitFor(folder);
    await saved('workbench.fileIcons', 'logos');
    await saved('workbench.folderIcons', 'cat');
    await driver.screenshot(join(output, 'icon-choices.png'));
  });

  it('opens color and strength when Liquid Glass is clicked', async () => {
    assert.equal(await driver.execute(`return !!document.querySelector('.liquid-options')`), false);
    await driver.click('.theme-card[data-theme-id="liquid-glass"]');
    await driver.waitForSelector('.liquid-options');
    assert.equal(await root('dataset.material'), 'glass');
    const blue = await accent();
    await driver.click('.swatch[data-color="pink"]');
    await saved('workbench.liquidGlass.color', 'pink');
    assert.notEqual(await accent(), blue);
    assert.equal(await root('dataset.theme'), 'liquid-glass');
  });

  it('changes the strength with the slider', async () => {
    const rim = () =>
      driver.execute(`return +document.documentElement.style.getPropertyValue('--glass-rim')`);
    const before = await rim();
    await driver.click('.strength input');
    await driver.press(Key.End);
    await saved('workbench.liquidGlass.strength', 100);
    const after = await rim();
    assert.ok(after > before, `rim ${before} -> ${after}`);
    assert.equal(
      await driver.execute(`return document.querySelector('.strength output').textContent`),
      '100%',
    );
  });

  it('saves a strength that was dragged and let go outside the slider', async () => {
    const [left, top, width, height] = await driver.execute(`
      const box = document.querySelector('.strength input').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height];`);
    // From the thumb at its end to the middle, letting go well below the track.
    await driver.drag([left + width - 8, top + height / 2], [left + width / 2, top + 120]);
    await eventually(async () => {
      const value = (await settings())['workbench.liquidGlass.strength'];
      assert.ok(value >= 35 && value <= 65, `saved ${value}`);
    }, 'dragged strength saved');
  });

  it('asks for color and strength from the theme list, and Escape keeps the old choice', async () => {
    await driver.press(Key.Control, 'w');
    const before = await accent();
    await pickTheme();
    await driver.press(Key.Down);
    await eventually(async () => assert.notEqual(await accent(), before), 'preview');
    await driver.press(Key.Escape);
    await eventually(async () => assert.equal(await accent(), before), 'back');
    assert.equal((await settings())['workbench.liquidGlass.color'], 'pink');

    await pickTheme();
    await driver.type('teal');
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return document.querySelector('.palette .field')?.placeholder.includes('strength')`,
    );
    await driver.type('medium');
    await driver.press(Key.Enter);
    await saved('workbench.liquidGlass.color', 'teal');
    await saved('workbench.liquidGlass.strength', 50);
  });

  it('comes back the same after a restart', async () => {
    const before = await accent();
    await app.restart();
    await driver.waitFor(`return document.documentElement.dataset.material === 'glass'`);
    assert.equal(await accent(), before);
    await driver.waitFor(`return !!document.querySelector('.tree-row .folder-icon')`);
    await driver.screenshot(join(output, 'liquid-glass.png'));
  });

  it('drops the glass again with another theme', async () => {
    await openThemesPage();
    await driver.click('.theme-card[data-theme-id="ocean"]');
    await driver.waitFor(`return document.documentElement.dataset.theme === 'ocean'`);
    assert.equal(await root('dataset.material ?? null'), null);
  });
});
