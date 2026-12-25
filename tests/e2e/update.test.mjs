/** The window that greets the first start after an update. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { launch } from './harness.mjs';
import { Key } from './webdriver.mjs';

const seen = `return document.querySelector('.update-window h2')?.textContent ?? null`;

describe('after an update', () => {
  let app;
  let driver;
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Trust folder');
    await driver.waitForSelector('.tree-row');
  });
  after(() => app?.close());

  const forget = () =>
    driver.execute(
      `return window.__TAURI_INTERNALS__.invoke('kv_set', { key: 'lastVersion', value: '0.0.1' })`,
    );

  it('says nothing on the first start', async () => {
    assert.equal(await driver.execute(seen), null);
  });

  it('says what is new once the application is started again', async () => {
    await forget();
    await app.restart();
    await driver.waitForSelector('.update-window');
    assert.match(await driver.execute(seen), /^Welcome to KittyCode \d+\.\d+\.\d+$/);
    assert.ok(
      await driver.execute(`return document.querySelectorAll('.update-notes li').length > 0`),
    );
    assert.match(
      await driver.execute(`return document.querySelector('.update-versions').textContent`),
      /^0\.0\.1\d/,
    );
    // The window has the focus, not a button of it: Enter must do nothing by accident.
    assert.ok(
      await driver.execute(
        `return document.activeElement === document.querySelector('.update-window')`,
      ),
    );
    await driver.press(Key.Enter);
    assert.notEqual(await driver.execute(seen), null);
    await driver.press(Key.Escape);
    await driver.waitFor(`return !document.querySelector('.update-window')`);
  });

  it('says it only once', async () => {
    await app.restart();
    await driver.waitForSelector('.tree-row');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await driver.execute(seen), null);
  });
});
