import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { eventually, launch, output, openMenu } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;

const tabTitles = () =>
  driver.execute(`return [...document.querySelectorAll('.tab-title')].map((t) => t.textContent)`);
const editorText = () =>
  driver.execute(
    `return [...document.querySelectorAll('.monaco-editor .view-line')]
       .sort((a, b) => parseInt(a.style.top) - parseInt(b.style.top))
       .map((l) => l.textContent.replaceAll('\\u00a0', ' ')).join('\\n')`,
  );
const readProject = (name) => readFile(join(app.project, name), 'utf8');
describe('workbench', { concurrency: false }, () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
  });
  after(async () => app?.close());
  afterEach(async (t) => {
    if (t.passed === false)
      await driver.screenshot(join(output, `failed-${t.name.replace(/\W+/g, '-')}.png`));
  });

  it('starts and asks whether to trust the folder', async () => {
    await driver.waitForSelector('.dialog');
    await driver.execute(`
      window.__errors = [];
      addEventListener('error', (e) => window.__errors.push(String(e.message)));
      addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));
      const original = console.error;
      console.error = (...args) => { window.__errors.push(args.join(' ')); original(...args); };
    `);
    await driver.click('.dialog button', 'Trust folder');
    await driver.waitFor(`return !document.querySelector('.trust-banner')`);
  });

  it('opens a file from the explorer with syntax colors', async () => {
    await driver.click('.tree-row', 'src');
    await driver.click('.tree-row', 'main.rs');
    await driver.waitFor(
      `return document.querySelector('.monaco-editor')?.textContent.includes('sum_of_squares')`,
    );
    const colors = await driver.waitFor(`
      const set = new Set([...document.querySelectorAll('.view-line span span')]
        .map((s) => getComputedStyle(s).color));
      return set.size >= 4 ? set.size : 0;`);
    assert.ok(colors >= 4, `expected several token colors, got ${colors}`);
    assert.deepEqual(await tabTitles(), ['main.rs']);
  });

  it('edits and saves with the keyboard', async () => {
    await driver.click('.view-line', 'fn main');
    await driver.press(Key.Control, Key.End);
    await driver.type('// saved by the test');
    await driver.waitForSelector('.tab.dirty');
    await driver.press(Key.Control, 's');
    await driver.waitFor(`return !document.querySelector('.tab.dirty')`);
    assert.match(await readProject('src/main.rs'), /\/\/ saved by the test$/);
  });

  it('runs editor commands bound to VS Code shortcuts', async () => {
    await driver.press(Key.Control, '/');
    await driver.press(Key.Control, 's');
    await eventually(
      async () => assert.match(await readProject('src/main.rs'), /\}\nsaved by the test$/),
      'toggle comment off',
    );
    await driver.press(Key.Control, '/');
    await driver.press(Key.Control, 's');
    await eventually(
      async () => assert.match(await readProject('src/main.rs'), /\n\/\/ saved by the test$/),
      'toggle comment on',
    );
    const before = (await readProject('src/main.rs')).split('\n').length;
    await driver.press(Key.Shift, Key.Alt, Key.Down);
    await driver.press(Key.Control, 's');
    await eventually(async () => {
      assert.equal((await readProject('src/main.rs')).split('\n').length, before + 1);
    }, 'duplicate line');
    await driver.press(Key.Control, Key.Shift, 'k');
    await driver.press(Key.Control, 's');
    await eventually(async () => {
      assert.equal((await readProject('src/main.rs')).split('\n').length, before);
    }, 'delete line');
  });

  it('opens a file by name with quick open', async () => {
    await driver.press(Key.Control, 'p');
    await driver.waitForSelector('.palette');
    await driver.type('app.ts');
    await driver.waitFor(
      `return document.querySelector('.palette-row')?.textContent.includes('app.ts')`,
    );
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return document.querySelector('.monaco-editor')?.textContent.includes('greet')`,
    );
    assert.match(await editorText(), /export interface Cat/);
  });

  it('closes and reopens a tab', async () => {
    await driver.press(Key.Control, 'w');
    await eventually(async () => assert.ok(!(await tabTitles()).includes('app.ts')), 'close');
    await driver.press(Key.Control, Key.Shift, 't');
    await eventually(async () => assert.ok((await tabTitles()).includes('app.ts')), 'reopen');
  });

  it('splits the editor', async () => {
    // Where the tabs are: with one editor in the title bar, split with their editors.
    const tabs = `return [document.querySelectorAll('.title-bar .tab').length > 0,
      document.querySelectorAll('.editor-group .tab-bar').length]`;
    assert.deepEqual(await driver.execute(tabs), [true, 0]);
    await driver.press(Key.Control, '\\');
    await driver.waitFor(`return document.querySelectorAll('.editor-group').length === 2`);
    assert.deepEqual(await driver.execute(tabs), [false, 2]);
    await driver.press(Key.Control, 'w');
    await driver.waitFor(`return document.querySelectorAll('.editor-group').length === 1`);
    assert.deepEqual(await driver.execute(tabs), [true, 0]);
  });

  it('keeps the tab in use in sight when the window gets narrow', async (t) => {
    // The rest of the title bar is in the window, with room to take hold of it. On Windows that
    // includes the window's own three buttons.
    const titleBarFits = async () =>
      assert.deepEqual(
        await driver.execute(`
          const right = (s) => document.querySelector(s).getBoundingClientRect().right;
          return {
            endsInside: right('.title-bar > :last-child') <= innerWidth + 1,
            freeStrip: right('.title-tabs') - right('.title-tabs .tab-bar') >= 24,
            search: document.querySelector('.command-center').getBoundingClientRect().width >= 24,
          };`),
        { endsInside: true, freeStrip: true, search: true },
      );
    for (const file of ['README.md', 'Cargo.toml', '.gitignore', 'Cargo.lock']) {
      await driver.click('.tree-row', file);
      await driver.waitFor(
        `return document.querySelector('.tab.active')?.textContent.includes(arguments[0])`,
        { args: [file] },
      );
      // A second click keeps the tab, or the next file would take its place.
      await driver.execute(`document.querySelector('.tab.active')
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    }
    await titleBarFits();
    // Back to this afterwards: not every screen has room for a size written down here.
    const size = await driver.call('GET', '/window/rect');
    const wide = await driver.execute(`return innerWidth`);
    const resized = await driver
      .call('POST', '/window/rect', { width: 760, height: 560 })
      .then(() => driver.waitFor(`return innerWidth < 800`, { timeout: 5000 }))
      .catch((error) => error);
    // The driver on Windows may be unable to size the window. Everywhere else it has to.
    if (resized !== true) {
      if (process.platform !== 'win32') throw resized;
      return t.skip(`this driver does not size the window: ${resized.message}`);
    }
    await driver.waitFor(
      `const strip = document.querySelector('.title-tabs .tabs').getBoundingClientRect();
       const tabs = document.querySelector('.title-tabs .tabs');
       const tab = document.querySelector('.title-tabs .tab.active').getBoundingClientRect();
       return innerWidth < 800 && tabs.scrollWidth > tabs.clientWidth &&
         tab.left >= strip.left - 1 && tab.right <= strip.right + 1;`,
      { what: 'the active tab within the narrowed strip' },
    );
    await driver.screenshot(join(output, 'narrow.png'));
    await titleBarFits();
    await driver.call('POST', '/window/rect', { width: size.width, height: size.height });
    await driver.waitFor(`return innerWidth === arguments[0]`, { args: [wide] });
  });

  it('keeps the side bar when its view is clicked again', async () => {
    await driver.click('.activity-item[data-view="explorer"]');
    await driver.click('.activity-item[data-view="explorer"]');
    assert.equal(
      await driver.execute(`return !!document.querySelector('.sidebar .activity-bar')`),
      true,
    );
  });

  it('creates a file in the explorer', async () => {
    await driver.click('.tree-row', 'demo');
    await driver.click('[aria-label="New file"]');
    await driver.waitForSelector('.name-input');
    await driver.type('notes.md');
    await driver.press(Key.Enter);
    await eventually(async () => assert.equal(await readProject('notes.md'), ''), 'file created');
    await eventually(async () => assert.ok((await tabTitles()).includes('notes.md')), 'tab');
  });

  it('runs commands in the integrated terminal', async () => {
    await driver.press(Key.Control, '`');
    await driver.waitForSelector('.terminal-pane .xterm');
    await driver.waitFor(
      `return document.querySelector('.xterm-rows')?.textContent.trim().length > 0`,
    );
    await driver.type('echo purr$((40+2)) > answer.txt; cat answer.txt');
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return document.querySelector('.xterm-rows').textContent.includes('purr42')`,
    );
    // PowerShell ends lines the Windows way.
    assert.equal((await readProject('answer.txt')).replaceAll('\r', ''), 'purr42\n');
  });

  it('opens the theme list on the current theme without switching', async () => {
    // Switching on opening showed as a flash and a short freeze.
    await driver.execute(`
      window.__themes = [];
      window.__watch = new MutationObserver(() =>
        window.__themes.push(document.documentElement.dataset.theme));
      window.__watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });`);
    await driver.click('button[aria-label="Color theme"]');
    await driver.waitFor(
      `return document.querySelector('.palette-row.selected')?.textContent.includes('Glass Pink')`,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(await driver.execute('return window.__themes'), []);
    // The arrow keys still preview, and leaving the list brings the old theme back.
    await driver.press(Key.Down);
    await driver.waitFor(`return window.__themes.length === 1`);
    await driver.press(Key.Escape);
    await driver.waitFor(`return document.documentElement.dataset.theme === 'glass-pink'`);
    await driver.execute('window.__watch.disconnect()');
  });

  it('switches themes and remembers the choice', async () => {
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.waitForSelector('.palette');
    await driver.type('color theme');
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return document.querySelector('.palette .field')?.placeholder.includes('theme')`,
    );
    await driver.type('white');
    await driver.press(Key.Enter);
    await driver.waitFor(`return document.documentElement.dataset.theme === 'white'`);
    await eventually(async () => {
      const settings = JSON.parse(await readFile(join(app.home, 'config/settings.json'), 'utf8'));
      assert.equal(settings['workbench.colorTheme'], 'white');
    }, 'theme saved');
    await driver.screenshot(join(output, 'theme-white.png'));
  });

  it('runs commands from the menu bar', async () => {
    const sideBar = `return !!document.querySelector('.sidebar-slot')`;
    for (const shown of [false, true]) {
      await openMenu(driver, 'View');
      await driver.click('.context-menu button', 'Toggle Side Bar');
      await driver.waitFor(`return !document.querySelector('.context-menu')`);
      assert.equal(await driver.execute(sideBar), shown);
    }
    // What cannot be done now is greyed out.
    await openMenu(driver, 'Run');
    const stop = `return [...document.querySelectorAll('.context-menu button')]
      .find((b) => b.textContent.includes('Stop Debugging')).disabled`;
    assert.equal(await driver.execute(stop), true);
    // The arrows walk along the bar, and Escape closes.
    await driver.press(Key.Right);
    await driver.waitFor(
      `return document.querySelector('.menu-title[aria-expanded="true"]')?.textContent === 'Terminal'`,
    );
    await driver.press(Key.Escape);
    await driver.waitFor(`return !document.querySelector('.context-menu')`);
  });

  it('copies and pastes through the Edit menu without losing the place', async () => {
    const choose = async (menu, entry) => {
      await openMenu(driver, menu);
      await driver.click('.context-menu button', entry);
    };
    const text = () =>
      // The editor that has the keyboard: a menu entry must give it back.
      driver.execute(
        `const editor = document.activeElement?.closest('.monaco-editor');
         return editor && [...editor.querySelectorAll('.view-line')]
           .sort((a, b) => parseInt(a.style.top) - parseInt(b.style.top))
           .map((l) => l.textContent.replaceAll('\\u00a0', ' ')).join('|')`,
      );
    await choose('File', 'New File');
    await driver.waitFor(`return document.activeElement?.closest('.monaco-editor') !== null`);
    await driver.type('purr');
    // Nothing is selected, so the line is copied, and pasted as a line.
    await choose('Edit', 'Copy');
    await choose('Edit', 'Paste');
    await eventually(async () => assert.equal(await text(), 'purr|purr'), 'line pasted');
    await choose('Selection', 'Select All');
    await choose('Edit', 'Cut');
    await eventually(async () => assert.equal(await text(), ''), 'cut');
    await choose('Edit', 'Paste');
    await eventually(async () => assert.equal(await text(), 'purr|purr'), 'pasted back');
    await choose('Edit', 'Undo');
    await eventually(async () => assert.equal(await text(), ''), 'undone');
    await driver.press(Key.Control, 'w');
    await driver.click('.dialog button', "Don't Save");
  });

  it('keeps the cursor right after the text, however long the line is', async () => {
    await openMenu(driver, 'File');
    await driver.click('.context-menu button', 'New File');
    await driver.waitFor(`return document.activeElement?.closest('.monaco-editor') !== null`);
    // A width measured with the wrong font adds up with every letter.
    await driver.type('let wide = "MMMMMMMMMMiiiiiiiiiiwwwwwwwwww0123456789"; // purr purr purr');
    const gap = () =>
      driver.execute(`
        const editor = document.activeElement.closest('.monaco-editor');
        const line = editor.querySelector('.view-line');
        const end = Math.max(...[...line.querySelectorAll('span span')]
          .map((span) => span.getBoundingClientRect().right));
        return editor.querySelector('.cursors-layer .cursor').getBoundingClientRect().left - end;`);
    await eventually(async () => {
      const off = await gap();
      assert.ok(Math.abs(off) <= 3, `the cursor is ${off} pixels off the end of the line`);
    }, 'cursor at the end');
    await driver.press(Key.Control, 'w');
    await driver.click('.dialog button', "Don't Save");
  });

  it('changes settings in the settings page', async () => {
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.page-body nav button', 'Editor');
    // Below the fold: WebKit's driver does not scroll a nested list to it.
    await driver.execute(
      `document.getElementById('setting-editor.minimap').scrollIntoView({ block: 'center' })`,
    );
    await driver.click('#setting-editor\\.minimap');
    await eventually(async () => {
      const settings = JSON.parse(await readFile(join(app.home, 'config/settings.json'), 'utf8'));
      assert.equal(settings['editor.minimap'], true);
    }, 'setting saved');
    await driver.press(Key.Control, 'w');
  });

  it('says what is running in the About window', async () => {
    await openMenu(driver, 'Help');
    await driver.click('.context-menu button', 'About KittyCode');
    await driver.waitForSelector('.about-window');
    const rows = await driver.execute(
      `return Object.fromEntries([...document.querySelectorAll('.about-facts div')]
         .map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]))`,
    );
    const { version } = JSON.parse(
      await readFile(new URL('../../apps/desktop/src-tauri/tauri.conf.json', import.meta.url)),
    );
    assert.equal(rows.Version, version);
    assert.match(rows.System, /^(Linux|macOS|Windows), /);
    assert.match(rows.Tauri, /^2\./);
    assert.match(rows['Web view'], /^\d+\./);
    // The dialog fades in, and the cat jumps up.
    await new Promise((resolve) => setTimeout(resolve, 700));
    await driver.screenshot(join(output, 'about.png'));
    await driver.click('.about-buttons button', 'Copy info');
    await eventually(async () => {
      const text = await driver.execute(
        `return window.__TAURI_INTERNALS__.invoke('plugin:clipboard-manager|read_text')`,
      );
      assert.match(text, new RegExp(`^KittyCode\\nVersion: ${version}\\n`));
    }, 'the copied info');
    await driver.press(Key.Escape);
    await driver.waitFor(`return !document.querySelector('.about-window')`);
  });

  it('has not logged any errors', async () => {
    const errors = await driver.execute('return window.__errors');
    // Monaco's clipboard workaround for WebKit starts a clipboard write on every click and key
    // press and logs when the web view refuses it or the next event cancels it. Driven by
    // WebDriver this happens depending on timing; nothing else is allowed.
    const clipboardNoise = /NotAllowedError: The request is not allowed|^Canceled: Canceled$/;
    assert.deepEqual(
      errors.filter((error) => !clipboardNoise.test(error)),
      [],
    );
  });
});
