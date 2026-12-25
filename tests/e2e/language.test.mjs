/** Language intelligence in the real app. Needs rust-analyzer, typescript-language-server
 * and pyright on PATH. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { eventually, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
const long = { timeout: 90000 };

const status = () => driver.execute(`return document.querySelector('.status-bar').textContent`);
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

async function goTo(line, column) {
  await driver.press(Key.Control, 'g');
  await driver.waitForSelector('.palette');
  await driver.type(`${line}:${column}`);
  await driver.press(Key.Enter);
  await driver.waitFor(
    `return document.querySelector('.status-bar').textContent.includes(arguments[0])`,
    { args: [`Ln ${line}, Col ${column}`] },
  );
}

describe('language servers', { concurrency: false }, () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.click('.dialog button', 'Trust folder');
  });
  after(async () => app?.close());
  afterEach(async (t) => {
    if (t.passed === false)
      await driver.screenshot(join(output, `failed-${t.name.replace(/\W+/g, '-')}.png`));
  });

  it('starts rust-analyzer and reports problems as you type', long, async () => {
    await quickOpen('main.rs');
    await has('.server-status[data-status=ready]', 'rust-analyzer');
    await goTo(17, 12);
    await driver.press(Key.End);
    await driver.press(Key.Enter);
    await driver.type('let broken: u32 = "text";');
    await driver.press(Key.Control, 's');
    await driver.press(Key.Control, Key.Shift, 'm');
    await has('.panel .list-row', 'mismatched types');
    await driver.waitForSelector('.squiggly-error', long);
    await driver.screenshot(join(output, 'rust-problems.png'));
  });

  it('completes, shows hover and goes to the definition', long, async () => {
    // Replace the broken line with a method call being typed.
    await driver.press(Key.Control, Key.Shift, 'k');
    // After the declaration of `cat`, so that it is in scope.
    await goTo(21, 3);
    await driver.press(Key.End);
    await driver.press(Key.Enter);
    await driver.type('cat.');
    await has('.suggest-widget .monaco-list-row', 'naps');
    await driver.screenshot(join(output, 'rust-completion.png'));
    await driver.press(Key.Escape);
    await driver.press(Key.Control, Key.Shift, 'k');

    await goTo(23, 40);
    // Once in a while on Windows the first ask shows nothing, although the server knows the name:
    // the renaming below works right after. Then ask again, as a person would.
    await eventually(
      async () => {
        await driver.press(Key.Escape);
        await driver.press(Key.Control, 'k');
        await driver.press(Key.Control, 'i');
        await has('.monaco-hover', 'fn sum_of_squares', { timeout: 5000 });
      },
      'hover',
      60000,
    );
    await driver.press(Key.Escape);
    await driver.press(Key.F12);
    await driver.waitFor(
      `return document.querySelector('.status-bar').textContent.includes('Ln 2,')`,
      long,
    );
  });

  it('renames a symbol and formats the document', long, async () => {
    await driver.press(Key.F2);
    // Monaco focuses the field 100 ms after showing it, which a busy machine can miss.
    // Then click into it, as a person would.
    const focused = `return !!document.activeElement?.closest('.rename-box')`;
    await driver.waitFor(focused, { timeout: 3000 }).catch(async () => {
      await driver.click('.rename-box input', undefined, { pointer: true });
      await driver.waitFor(focused);
    });
    await driver.press(Key.Control, 'a');
    await driver.type('square_sum');
    await driver.press(Key.Enter);
    await has('.view-line', 'fn square_sum');
    await goTo(3, 1);
    await driver.press(Key.End);
    await driver.press(Key.Enter);
    await driver.type('let    spaced=1;');
    await driver.press(Key.Shift, Key.Alt, 'f');
    // The inlay hint with the inferred type is part of the line.
    await has('.view-line', 'let spaced: i32 = 1;');
    await driver.press(Key.Control, 's');
    await eventually(async () => {
      const source = await readFile(join(app.project, 'src/main.rs'), 'utf8');
      assert.match(source, /fn square_sum\(n: u32\)/);
      assert.match(source, /square_sum\(10\)/);
      assert.match(source, /\n    let spaced = 1;\n/);
    }, 'saved');
    // Saving runs cargo check again, which clears the error from the first test.
    await driver.waitFor(
      `return !document.querySelector('.panel').textContent.includes('mismatched types')`,
      long,
    );
  });

  it('uses the TypeScript language server', long, async () => {
    await quickOpen('app.ts');
    await has('.server-status[data-status=ready]', 'TypeScript');
    await driver.press(Key.Control, Key.End);
    await driver.type('const wrong: number = greet({ name: "a", naps: 1 });');
    await has('.panel .list-row', "Type 'string' is not assignable to type 'number'");
    await driver.press(Key.Control, 'z');
    await driver.press(Key.Control, 's');
  });

  it('uses Pyright for Python', long, async () => {
    await quickOpen('stats.py');
    await has('.server-status[data-status=ready]', 'Pyright');
    await driver.press(Key.Control, Key.End);
    await driver.type('mean(undefined_name)');
    await has('.panel .list-row', '"undefined_name" is not defined');
    await driver.press(Key.Control, 's');
  });

  it('keeps no server running without trust', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.type('stop trusting');
    await driver.press(Key.Enter);
    await driver.click('.dialog button', 'Restrict');
    await driver.waitFor(`return !document.querySelector('.server-status[data-status]')
      || document.querySelector('.server-status').dataset.status === 'missing'`);
    assert.match(await status(), /Restricted/);
  });
});
