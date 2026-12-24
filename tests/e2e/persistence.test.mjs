/** Auto save, drag and drop, pausing a program, and what survives a restart. Needs debugpy. */
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { binary, eventually, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
const long = { timeout: 120000 };
const inProject = (name) => join(app.project, name);
const exists = (name) =>
  access(inProject(name)).then(
    () => true,
    () => false,
  );

const centre = (selector, text = '') =>
  driver.waitFor(
    `const [s, t] = arguments;
     const el = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t));
     if (!el) return null;
     const box = el.getBoundingClientRect();
     return [box.left + box.width / 2, box.top + box.height / 2];`,
    { args: [selector, text], what: `${selector} "${text}"` },
  );

const choose = (selector, value) =>
  driver.execute(
    `const select = document.querySelector(arguments[0]);
     const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
     set.call(select, arguments[1]);
     select.dispatchEvent(new Event('change', { bubbles: true }));`,
    selector,
    value,
  );

async function open(name) {
  await driver.press(Key.Control, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(name);
  await driver.waitFor(
    `return document.querySelector('.palette-row')?.textContent.includes(arguments[0])`,
    { args: [name] },
  );
  await driver.press(Key.Enter);
  await driver.waitFor(`return !document.querySelector('.palette')`);
}

describe('saving, moving and coming back', () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.activity-bar');
    await driver.click('.dialog button', 'Trust folder');
  });
  after(async () => {
    await driver?.screenshot(join(output, 'persistence.png')).catch(() => {});
    await app?.close();
  });

  it('saves by itself when auto save is on', long, async () => {
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Files');
    await driver.waitForSelector('[id="setting-files.autoSave"]');
    await choose('[id="setting-files.autoSave"]', 'afterDelay');
    await open('README.md');
    await driver.press(Key.Control, Key.End);
    await driver.type('unattended');
    await eventually(
      async () => assert.match(await readFile(inProject('README.md'), 'utf8'), /unattended/),
      'saved without a command',
    );
  });

  it('moves a file when it is dragged onto a folder', long, async () => {
    await writeFile(inProject('movable.txt'), 'x\n');
    await driver.press(Key.Control, Key.Shift, 'e');
    await driver.drag(await centre('.tree-row', 'movable.txt'), await centre('.tree-row', 'web'));
    await eventually(async () => {
      assert.equal(await exists('web/movable.txt'), true);
      assert.equal(await exists('movable.txt'), false);
    }, 'moved');
  });

  it('pauses, restarts and stops a running program', long, async () => {
    await writeFile(inProject('loop.py'), 'import time\n\nwhile True:\n    time.sleep(0.05)\n');
    await open('loop.py');
    await driver.press(Key.Control, Key.Shift, 'd');
    await driver.waitFor(
      `return [...document.querySelectorAll('.debug-launcher option')]
         .some((o) => o.textContent === 'Debug current Python file')`,
    );
    await choose('.debug-launcher select', 'Debug current Python file');
    await driver.press(Key.F5);
    const paused = `return !!document.querySelector('.debug-view .frame')`;
    // The button is disabled until the program runs.
    await driver.waitForSelector('.debug-toolbar button[aria-label^="Pause"]:not(:disabled)');
    // Paused in the first moments, only the debugger's own start-up code is on the stack.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await driver.click('.debug-toolbar button[aria-label^="Pause"]');
    await driver.waitFor(paused, { what: 'a paused program' });
    await driver.click('.debug-toolbar button[aria-label^="Restart"]');
    // The new run is not paused.
    await driver.waitForSelector('.debug-toolbar button[aria-label^="Pause"]:not(:disabled)');
    await driver.press(Key.Shift, Key.F5);
    await driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);
  });

  it('opens the same folder with the same layout after a restart', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'e');
    if (!(await driver.execute(`return !!document.querySelector('.panel-tab')`)))
      await driver.press(Key.Control, 'j');
    await driver.waitForSelector('.panel-tab');
    await driver.drag(
      await centre('.panel-tab', 'Problems'),
      await centre('.activity-item[data-view="explorer"]'),
    );
    await driver.waitForSelector('.activity-item[data-view="problems"]');
    await driver.click('.activity-item[data-view="explorer"]');
    // The layout is written shortly after the last change.
    await new Promise((resolve) => setTimeout(resolve, 1200));

    await driver.stop();
    await driver.start(binary, []);
    await driver.waitForSelector('.activity-item[data-view="problems"]', 30000);
    await driver.waitFor(
      `return [...document.querySelectorAll('.tree-row')].some((r) => r.textContent.includes('README.md'))`,
      { what: 'the folder of the last run', timeout: 30000 },
    );
  });
});
