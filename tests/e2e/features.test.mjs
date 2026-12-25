/** The workbench features that the other suites do not reach. Needs debugpy. */
import assert from 'node:assert/strict';
import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { eventually, here, launch, output } from './harness.mjs';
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

const has = (selector, text) =>
  driver
    .waitFor(
      `const [s, t] = arguments;
       return [...document.querySelectorAll(s)]
         .some((el) => el.textContent.replaceAll('\\u00a0', ' ').includes(t))`,
      { args: [selector, text], what: `${selector} with "${text}"`, timeout: 30000 },
    )
    .catch(async (error) => {
      const shown = await driver.execute(
        `return [...document.querySelectorAll(arguments[0])].map((e) => e.textContent).join('|')`,
        selector,
      );
      throw new Error(`${error.message}; it shows ${JSON.stringify(shown.slice(-600))}`);
    });

/** The centre of the first element matching `selector` whose text contains `text`. */
const centre = (selector, text = '') =>
  driver.waitFor(
    `const [s, t] = arguments;
     const el = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t));
     if (!el) return null;
     const box = el.getBoundingClientRect();
     return [box.left + box.width / 2, box.top + box.height / 2];`,
    { args: [selector, text], what: `${selector} "${text}"` },
  );

async function command(title) {
  await driver.press(Key.Control, Key.Shift, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(title);
  await driver
    .waitFor(`return document.querySelector('.palette-row')?.textContent.includes(arguments[0])`, {
      args: [title],
    })
    .catch(async (error) => {
      const shown = await driver.execute(
        `return [document.querySelector('.palette .field')?.value, ...[...document.querySelectorAll('.palette-row')].slice(0, 3).map((r) => r.textContent)]`,
      );
      throw new Error(`${error.message}; the palette shows ${JSON.stringify(shown)}`);
    });
  await driver.press(Key.Enter);
}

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
  await has('.tab.active', name);
}

// A real right click cannot be used: WebKitWebDriver releases the wrong button afterwards,
// and every later click arrives without pointer events.
const menu = async (rowName, entry) => {
  const [x, y] = await centre('.tree-row', rowName);
  await driver.execute(
    `const [x, y] = arguments;
     document.elementFromPoint(x, y).dispatchEvent(
       new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));`,
    x,
    y,
  );
  await driver.click('.context-menu button', entry);
};

const pickRepository = (name) =>
  driver.execute(
    `const select = document.querySelector('.repository-picker select');
     const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
     set.call(select, [...select.options].find((o) => o.text === arguments[0]).value);
     select.dispatchEvent(new Event('change', { bubbles: true }));`,
    name,
  );

describe('workbench features', () => {
  before(async () => {
    app = await launch({
      folders: [['second', { 'notes/todo.txt': 'water the plants\n' }]],
    });
    driver = app.driver;
    await driver.waitForSelector('.activity-bar');
    await driver.click('.dialog button', 'Trust folder');
  });
  beforeEach(async () => {
    await driver.press(Key.Escape);
  });
  after(async () => {
    await driver?.screenshot(join(output, 'features.png')).catch(() => {});
    await app?.close();
  });

  it('works with several folders in one workspace', long, async () => {
    await has('.tree-row', 'demo');
    await has('.tree-row', 'second');
    await open('todo.txt');
    await driver.press(Key.Control, Key.Shift, 'f');
    await driver.waitForSelector('.search-view input');
    await driver.type('the');
    await has('.search-view', 'todo.txt');
    await has('.search-view', 'main.rs');
    // Source control works on one folder at a time and says which.
    await driver.press(Key.Control, Key.Shift, 'e');
    await driver.click('.activity-item[data-view="scm"]');
    await has('.repository-picker option', 'second');
    await pickRepository('second');
    await has('.git-view', 'not a Git repository');
    await pickRepository('demo');
    await has('.git-view', 'Commit');
  });

  it('creates, renames, moves and trashes files in the explorer', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'e');
    await writeFile(inProject('old-name.txt'), 'x\n');
    await menu('old-name.txt', 'Rename');
    await driver.waitForSelector('.explorer input');
    await driver.press(Key.Control, 'a');
    await driver.type('new-name.txt');
    await driver.press(Key.Enter);
    await eventually(async () => assert.equal(await exists('new-name.txt'), true), 'renamed');

    await menu('new-name.txt', 'Cut');
    await menu('web', 'Paste');
    await eventually(async () => assert.equal(await exists('web/new-name.txt'), true), 'moved');

    await driver.waitForSelector('.tree-row[data-path$="web/new-name.txt"]');
    await driver.waitFor(
      `return document.querySelectorAll('.tree-row[data-path$="new-name.txt"]').length === 1`,
    );
    await menu('new-name.txt', 'Move to Trash');
    await driver.click('.dialog button.primary, .dialog button.danger', 'Trash');
    await eventually(async () => assert.equal(await exists('web/new-name.txt'), false), 'trashed');
  });

  it('keeps the history of a file and compares with it', long, async () => {
    await open('README.md');
    await driver.press(Key.Control, Key.End);
    await driver.type('first addition');
    await driver.press(Key.Control, 's');
    await eventually(
      async () => assert.match(await readFile(inProject('README.md'), 'utf8'), /first/),
      'saved',
    );
    await command('Show File History');
    await driver.waitFor(
      `return document.querySelector('.palette .field')?.placeholder.startsWith('Versions of')`,
    );
    // The oldest version is the file as it was before the save.
    await driver.press(Key.Up);
    await driver.press(Key.Enter);
    await has('.tab.active', 'earlier');
    await driver.waitForSelector('.monaco-diff-editor');
    await has('.monaco-diff-editor', 'first addition');
  });

  it('shows who changed the current line', long, async () => {
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Git');
    await driver.click('[id="setting-git.blame"]');
    await open('main.rs');
    await driver.click('.view-line', 'fn sum_of_squares');
    await has('.blame-annotation', 'Demo');
  });

  it('splits the terminal and searches its output', long, async () => {
    await driver.press(Key.Control, '`');
    await driver.waitForSelector('.terminal-pane .xterm');
    await driver.waitFor(
      `return document.querySelector('.xterm-rows')?.textContent.trim().length > 0`,
    );
    await driver.type('echo find-this-again');
    await driver.press(Key.Enter);
    // Once in the typed command and once as its output.
    await driver.waitFor(
      `return document.querySelector('.xterm-rows').textContent.split('find-this-again').length > 2`,
    );
    await driver.press(Key.Control, '\\');
    // The new pane takes the focus once its shell is there.
    await driver.waitFor(
      `return document.querySelectorAll('.terminal-pane .xterm').length === 2
         && document.querySelectorAll('.terminal-pane')[1].classList.contains('active')`,
    );
    await driver.click('.terminal-pane .xterm');
    await driver.waitFor(
      `return document.querySelector('.terminal-pane').classList.contains('active')`,
    );
    await driver.press(Key.Control, 'f');
    await driver.waitForSelector('.terminal-find input');
    await driver.type('find-this');
    await driver.waitFor(`return !!document.querySelector('.xterm-selection div')`, {
      what: 'a highlighted match',
    });
  });

  it('moves a view between the panel and the side bar, and resizes it', long, async () => {
    await driver.drag(
      await centre('.panel-tab', 'Problems'),
      await centre('.activity-item[data-view="explorer"]'),
    );
    await driver.waitForSelector('.activity-item[data-view="problems"]');
    assert.equal(
      await driver.execute(
        `return [...document.querySelectorAll('.panel-tab')].some((t) => t.textContent.includes('Problems'))`,
      ),
      false,
    );
    const width = () =>
      driver.execute(`return document.querySelector('.sidebar').getBoundingClientRect().width`);
    const before = await width();
    const [x, y] = await centre('.splitter.horizontal, .splitter.vertical');
    await driver.drag([x, y], [x + 90, y]);
    await driver.waitFor(
      `return document.querySelector('.sidebar').getBoundingClientRect().width > arguments[0] + 50`,
      { args: [before] },
    );
    await driver.drag(
      await centre('.activity-item[data-view="problems"]'),
      await centre('.panel-tab', 'Output'),
    );
    await has('.panel-tab', 'Problems');
  });

  it('records a shortcut, warns about the conflict and resets it', long, async () => {
    await command('Keyboard Shortcuts');
    await driver.waitForSelector('.keybindings-page');
    const row = '.keybinding-row[data-command="workbench.action.tasks.runTask"]';
    // The search narrows the list down to the command.
    await driver.click('.keybindings-page input[placeholder^="Search"]');
    await driver.type('run task');
    await driver.waitFor(`return document.querySelectorAll('.keybinding-row').length === 1`);
    await driver.click(`${row} button[aria-label="Change"]`);
    await driver.press(Key.Control, 'p');
    // The keys are recorded, not executed: quick open must stay closed.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await driver.execute(`return !!document.querySelector('.palette')`), false);
    await driver.press(Key.Enter);
    await has('.keybindings-page .notice', 'Conflicts');
    const file = join(app.home, 'config/keybindings.json');
    await eventually(
      async () => assert.match(await readFile(file, 'utf8'), /tasks\.runTask/),
      'saved',
    );
    await driver.click('.keybindings-page button', 'Reset All');
    await driver.click('.dialog button', 'Reset');
    await eventually(
      async () => assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), []),
      'reset',
    );
  });

  it('breaks on an exception', long, async () => {
    await writeFile(
      inProject('boom.py'),
      'def fail():\n    raise ValueError("boom")\n\n\nfail()\n',
    );
    await open('boom.py');
    await driver.press(Key.Control, Key.Shift, 'd');
    // The configurations are read after the view appears.
    await has('.debug-launcher option', 'Debug current Python file');
    await driver.execute(
      `const select = document.querySelector('.debug-launcher select');
       const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
       set.call(select, arguments[0]);
       select.dispatchEvent(new Event('change', { bubbles: true }));`,
      'Debug current Python file',
    );
    // The choice outlives a visit to a file for which the configuration is not offered.
    await open('main.rs');
    await open('boom.py');
    await driver.press(Key.F5);
    await driver.waitForSelector('.status-bar.debugging');
    await has('.debug-view', 'boom');
    await has('.debug-view', 'fail');
    await driver.press(Key.Shift, Key.F5);
    await driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);
  });

  it('applies every theme that is a file', long, async () => {
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Themes');
    const ids = await driver.waitFor(
      `const cards = [...document.querySelectorAll('.theme-card')];
       return cards.length ? cards.map((c) => c.dataset.themeId) : null`,
    );
    // Liquid Glass is computed, not a file; appearance.test.mjs covers it.
    const files = await readdir(resolve(here, '../../themes'));
    assert.deepEqual(ids.toSorted(), [...files, 'liquid-glass'].toSorted());
    for (const id of files) {
      await driver.execute(
        `document.querySelector(arguments[0]).scrollIntoView({ block: 'center' })`,
        `.theme-card[data-theme-id="${id}"]`,
      );
      await driver.click(`.theme-card[data-theme-id="${id}"]`);
      const theme = JSON.parse(
        await readFile(resolve(here, `../../themes/${id}/theme.json`), 'utf8'),
      );
      await driver.waitFor(
        `return document.documentElement.dataset.theme === arguments[0]
           && getComputedStyle(document.documentElement)
             .getPropertyValue('--color-accent').trim() === arguments[1]`,
        { args: [id, theme.colors.accent], what: `the colors of ${id}` },
      );
    }
  });
});
