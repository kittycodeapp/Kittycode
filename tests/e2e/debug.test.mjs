/** Debugging in the real app. Needs lldb-dap and debugpy. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
const long = { timeout: 90000 };

const has = (selector, text, options = long) =>
  driver.waitFor(
    `const [s, t] = arguments;
     return [...document.querySelectorAll(s)]
       .some((el) => el.textContent.replaceAll('\\u00a0', ' ').includes(t))`,
    { args: [selector, text], what: `${selector} with "${text}"`, ...options },
  );

async function quickOpen(name) {
  await driver.press(Key.Control, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(name);
  await driver.waitFor(
    `return document.querySelector('.palette-row')?.textContent.includes(arguments[0])`,
    { args: [name] },
  );
  await driver.press(Key.Enter);
  await driver.waitFor(`return !document.querySelector('.palette')`);
  await has('.tab.active', name, { timeout: 10000 });
}

/** The glyph margin lies left of the line numbers. */
async function clickGutter(line, button = 0) {
  const point = await driver.waitFor(
    `const number = [...document.querySelectorAll('.margin-view-overlays .line-numbers')]
       .find((el) => el.textContent === String(arguments[0]));
     const margin = document.querySelector('.monaco-editor .margin');
     if (!number || !margin) return null;
     const box = number.getBoundingClientRect();
     return [margin.getBoundingClientRect().left + 9, box.top + box.height / 2];`,
    { args: [line] },
  );
  await driver.clickAt(point[0], point[1], button);
}

const variable = (name, value) =>
  driver.waitFor(
    `return [...document.querySelectorAll('.debug-view .variable-row')].some(
       (row) => row.querySelector('.variable-name')?.textContent === arguments[0]
         && row.querySelector('.variable-value')?.textContent.includes(arguments[1]))`,
    { args: [name, value], what: `${name} = ${value}`, ...long },
  );

const selectConfiguration = async (name) => {
  await driver.waitFor(
    `return [...document.querySelectorAll('.debug-launcher option')]
       .some((o) => o.value === arguments[0])`,
    { args: [name] },
  );
  await driver.execute(
    `const select = document.querySelector('.debug-launcher select');
     const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
     set.call(select, arguments[0]);
     select.dispatchEvent(new Event('change', { bubbles: true }));`,
    name,
  );
};

const notDebugging = () =>
  driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);

const pausedAt = (file, line) => has('.debug-view .frame.selected', `${file}:${line}`);

/** What passed between the application and the debugger, for a failure the picture cannot explain. */
async function printDebuggerLog() {
  await driver.click('.panel-tab', 'Output');
  for (const channel of ['Debug protocol', 'Debug adapter']) {
    await driver.execute(
      `const select = document.querySelector('[aria-label="Output channel"]');
       const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
       set.call(select, arguments[0]);
       select.dispatchEvent(new Event('change', { bubbles: true }));`,
      channel,
    );
    const lines = await driver.execute(
      `return document.querySelector('.panel pre.log')?.textContent.split('\\n')`,
    );
    console.log(`--- ${channel}, the last lines ---`);
    for (const line of (lines ?? []).slice(-60)) console.log(line.slice(0, 400));
  }
}

describe('debugging', { concurrency: false }, () => {
  before(async () => {
    app = await launch({ settings: { 'advanced.logProtocol': true } });
    driver = app.driver;
    await driver.click('.dialog button', 'Trust folder');
  });
  after(async () => app?.close());
  afterEach(async (t) => {
    if (t.passed !== false) return;
    await driver.screenshot(join(output, `failed-${t.name.replace(/\W+/g, '-')}.png`));
    await printDebuggerLog().catch((error) => console.log(`No debugger log: ${error.message}`));
  });

  it('sets a breakpoint in the gutter', long, async () => {
    await quickOpen('main.rs');
    await clickGutter(6);
    await driver.waitForSelector('.breakpoint.plain');
    await clickGutter(6);
    await driver.waitFor(`return !document.querySelector('.breakpoint')`);
    await clickGutter(6);
    await driver.waitForSelector('.breakpoint.plain');
  });

  it('builds with Cargo, stops at it and shows variables', long, async () => {
    await driver.press(Key.F5);
    await pausedAt('main.rs', 6);
    await has('.stop-reason', 'breakpoint');
    await variable('square', '1');
    await variable('total', '0');
    await driver.waitForSelector('.status-bar.debugging');
    await driver.waitForSelector('.debug-arrow');
    await driver.waitForSelector('.debug-toolbar.floating');
    await driver.screenshot(join(output, 'debugging.png'));
  });

  it('steps, watches and evaluates', long, async () => {
    await driver.press(Key.F10);
    await pausedAt('main.rs', 4);
    await variable('total', '1');

    await driver.click('.debug-view button[aria-label="Add expression"]');
    await driver.waitForSelector('.dialog input');
    await driver.type('total + 41');
    await driver.press(Key.Enter);
    await variable('total + 41', '42');

    await driver.press(Key.Control, Key.Shift, 'y');
    await driver.click('.debug-input');
    await driver.type('total + 99');
    await driver.press(Key.Enter);
    await has('.console-result', '100');
  });

  it('continues to the next hit, then to the end', long, async () => {
    await driver.press(Key.F5);
    await pausedAt('main.rs', 6);
    await variable('square', '4');
    await clickGutter(6);
    await driver.waitFor(`return !document.querySelector('.breakpoint')`);
    await driver.press(Key.F5);
    await driver.press(Key.Control, Key.Shift, 'y');
    await has('.debug-output', 'sum of squares: 385');
    await has('.debug-output', 'exited with code 0');
    await driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);
  });

  it('debugs a Python file with a condition, and stops on request', long, async () => {
    await quickOpen('stats.py');
    await clickGutter(4, 2);
    await driver.click('.context-menu button', 'Add Conditional Breakpoint');
    await driver.waitForSelector('.dialog input');
    await driver.type('value == 4.0 or value == 4');
    await driver.press(Key.Enter);
    await driver.waitForSelector('.breakpoint.condition');

    await driver.press(Key.Control, Key.Shift, 'd');
    await selectConfiguration('Debug current Python file');
    await driver.press(Key.F5);
    await pausedAt('stats.py', 4);
    await variable('value', '4');
    await variable('total', '3');
    await has('.debug-view label', 'Uncaught Exceptions');
    await driver.press(Key.Shift, Key.F5);
    await driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);
    assert.ok(await driver.execute(`return !!document.querySelector('.breakpoint.condition')`));
  });

  it('can be stopped while the build is still running', long, async () => {
    const config = (name, extra) => ({
      name,
      type: 'debugpy',
      request: 'launch',
      program: '${workspaceFolder}/scripts/stats.py',
      ...extra,
    });
    await mkdir(join(app.project, '.kittycode'), { recursive: true });
    await writeFile(
      join(app.project, '.kittycode/launch.json'),
      JSON.stringify({
        configurations: [config('Slow build', { preLaunchCommand: 'sleep 60' })],
      }),
    );
    for (let round = 0; round < 2; round++) {
      await driver.press(Key.F5);
      await driver.waitForSelector('.status-bar.debugging');
      await has('.panel', 'sleep');
      await driver.press(Key.Shift, Key.F5);
      await notDebugging();
    }
    await driver.press(Key.Control, Key.Shift, 'y');
    await has('.debug-output', 'Starting was cancelled.');
  });
});
