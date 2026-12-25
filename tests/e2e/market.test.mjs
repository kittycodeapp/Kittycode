/**
 * The marketplace in the real app, reached from a link and from the Extensions view, with a
 * marketplace that this test serves itself.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { build, root as sources } from '../../scripts/plugins.mjs';
import { binary, eventually, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
let server;
let packages;
const long = { timeout: 90000 };
// A release build ignores the address of a test marketplace, as it should.
const skip = process.env.KITTYCODE_BINARY && 'needs a debug build';

const has = (selector, text) =>
  driver.waitFor(
    `const [s, t] = arguments;
     return [...document.querySelectorAll(s)]
       .some((el) => el.textContent.replaceAll('\\u00a0', ' ').includes(t))`,
    { args: [selector, text], what: `${selector} with "${text}"` },
  );

const dialog = async (title) => {
  await has('.dialog', title);
  return driver.execute(`return document.querySelector('.dialog').textContent`);
};

const noDialog = () => driver.waitFor(`return !document.querySelector('.dialog')`);

const card = (id) => `.extension-card[data-extension="${id}"]`;
const section = (title) => `section[aria-label="${title}"]`;

/** What GitHub says about the release that holds the packages, as far as it is used. */
const release = {
  assets: [
    { name: 'scalelol.date-stamp-1.0.0.kcx.json', download_count: 12 },
    { name: 'scalelol.date-stamp-0.9.0.kcx.json', download_count: 3 },
  ],
};

const installed = () =>
  driver.execute(
    `return window.__TAURI_INTERNALS__.invoke('ext_list')
       .then(({ extensions }) => extensions.map((e) => [e.id, e.enabled]))`,
  );

/** What a browser or a terminal does: start KittyCode again, with one argument or none. */
async function startAgain(...args) {
  const second = spawn(binary, args, { env: app.env, stdio: 'ignore' });
  try {
    const code = await new Promise((resolve, reject) => {
      second.once('error', reject);
      second.once('exit', resolve);
      setTimeout(() => reject(new Error('the second start kept running')), 15000).unref();
    });
    assert.equal(code, 0);
  } finally {
    second.kill();
  }
}

async function runCommand(title) {
  await driver.press(Key.Control, Key.Shift, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(title);
  await has('.palette-row', title);
  await driver.press(Key.Enter);
  await driver.waitFor(`return !document.querySelector('.palette')`);
}

describe('marketplace', { skip }, () => {
  before(async () => {
    packages = await mkdtemp(join(tmpdir(), 'kittycode-market-'));
    await build(packages);
    server = createServer(async (request, response) => {
      if (request.url === '/release.json') return response.end(JSON.stringify(release));
      // The text about a plugin comes from its folder, everything else was packed above.
      const readme = /^\/([a-z0-9.-]+)\/README\.md$/.exec(request.url);
      try {
        response.end(
          await readFile(
            readme
              ? join(sources, basename(readme[1]), 'README.md')
              : join(packages, basename(request.url)),
          ),
        );
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    app = await launch({
      // The link is what starts the app.
      args: ['kittycode://install/kittycode.json-tools'],
      env: {
        KITTYCODE_MARKET_URL: `http://127.0.0.1:${server.address().port}/`,
        KITTYCODE_SINGLE_INSTANCE: '1',
      },
    });
    driver = app.driver;
    // What goes wrong in the page from here on is looked at below.
    await driver.waitFor(`return !!window.__TAURI_INTERNALS__`);
    await driver.execute(`
      window.__errors = [];
      addEventListener('error', (e) => window.__errors.push(String(e.message)));
      addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));
      const original = console.error;
      console.error = (...args) => { window.__errors.push(args.join(' ')); original(...args); };
    `);
  }, long);

  after(async () => {
    await app?.close();
    server?.close();
    if (packages) await rm(packages, { recursive: true, force: true });
  });

  it('asks before adding what the link that started it names', long, async () => {
    const text = await dialog('Add JSON Tools?');
    assert.match(text, /Version 1\.0\.0 by kittycode/);
    assert.match(text, /Change the text of files of the open folder in the editor/);
    assert.deepEqual(await installed(), []);
    // The dialog fades in.
    await new Promise((resolve) => setTimeout(resolve, 600));
    await driver.screenshot(join(output, 'market-add.png'));
    await driver.click('.dialog button', 'Add');
    await has('.toast', 'JSON Tools 1.0.0 was added to KittyCode.');
    assert.deepEqual(await installed(), [['kittycode.json-tools', true]]);
  });

  it('has the plugin working at once', long, async () => {
    await runCommand('New File');
    await driver.waitForSelector('.monaco-editor textarea, .monaco-editor .native-edit-context');
    await driver.type('[3,1]');
    await runCommand('JSON: Format');
    await driver.waitFor(
      `const lines = document.querySelector('.view-lines').textContent.replaceAll('\\u00a0', ' ');
       return document.querySelectorAll('.view-line').length === 5 && lines.includes('  3,')`,
      { what: 'the formatted JSON' },
    );
  });

  it('takes a link while it runs, and leaves it at that when refused', long, async () => {
    await startAgain('kittycode://install/kittycode.encode-decode');
    await dialog('Add Encode and Decode?');
    await driver.click('.dialog button', 'Cancel');
    await noDialog();
    assert.deepEqual(await installed(), [['kittycode.json-tools', true]]);
  });

  it('says so when there is nothing to add', long, async () => {
    await startAgain('kittycode://install/kittycode.json-tools');
    await has('.toast', 'JSON Tools is already installed.');
    await startAgain('kittycode://install/kittycode.nothing');
    await has('.toast', 'kittycode.nothing is not in the marketplace');
    await noDialog();
  });

  it('lists the marketplace beside what is installed', long, async () => {
    // The errors up to here were asked for.
    await driver.execute('window.__errors.length = 0');
    await driver.press(Key.Control, Key.Shift, 'x');
    await driver.waitForSelector('.extensions-view');
    await has(`${section('Installed')} ${card('kittycode.json-tools')}`, 'JSON Tools');
    await has(`${section('Marketplace')} ${card('kittycode.encode-decode')}`, 'Encode and Decode');
    // All versions of a plugin count together.
    await has(`${card('scalelol.date-stamp')} .extension-downloads`, '15');
    await driver.screenshot(join(output, 'extensions-market.png'));
  });

  it('finds an extension by searching and installs it from there', long, async () => {
    await driver.click('.extensions-search input');
    await driver.type('stamp date');
    await driver.waitFor(`return document.querySelectorAll('.extension-card').length === 1`);
    await driver.click(`${card('scalelol.date-stamp')} button`, 'Install');
    const text = await dialog('Add Date Stamp?');
    assert.match(text, /by scalelol/);
    await driver.click('.dialog button', 'Add');
    await has(`${section('Installed')} ${card('scalelol.date-stamp')}`, 'Date Stamp');
    await driver.click('.extensions-search input');
    await driver.press(Key.Escape);
    await driver.waitFor(`return document.querySelectorAll('.extension-card').length > 1`);
  });

  it('shows the page of an extension with its README', long, async () => {
    await driver.click(`${card('scalelol.date-stamp')} .extension-open`);
    await has('.extension-page h1', 'Date Stamp');
    await has('.extension-page', 'Change the text of files of the open folder');
    await has('.extension-page', 'Date Stamp: Insert Date and Time');
    await has('.extension-page .markdown li', 'writes');
    await has('.extension-page', '15 downloads');
    // The page is painted a moment after it is there.
    await new Promise((resolve) => setTimeout(resolve, 600));
    await driver.screenshot(join(output, 'extension-page.png'));
  });

  it('removes it again from the list', long, async () => {
    await driver.click('button[aria-label="Manage Date Stamp"]');
    await driver.click('.context-menu button', 'Uninstall');
    await dialog('Uninstall Date Stamp?');
    await driver.click('.dialog button', 'Uninstall');
    await has(`${section('Marketplace')} ${card('scalelol.date-stamp')}`, 'Install');
    assert.deepEqual(await installed(), [['kittycode.json-tools', true]]);
    // The page stays, and offers it again.
    await has('.extension-page button', 'Install');
    await driver.press(Key.Control, 'w');
  });

  it('updates an installed extension, and runs the new code at once', long, async () => {
    const id = 'kittycode.encode-decode';
    const manifest = JSON.parse(await readFile(join(sources, id, 'extension.json'), 'utf8'));
    // An older copy that does something else under the same command.
    const old = join(packages, 'old');
    await mkdir(old);
    await writeFile(join(old, 'extension.json'), JSON.stringify({ ...manifest, version: '0.9.0' }));
    await writeFile(
      join(old, 'main.js'),
      `exports.activate = () => kittycode.commands.registerCommand('${id}.base64Encode',
         () => kittycode.editor.replaceDocument('the old code'));`,
    );
    await driver.execute(
      `const { invoke } = window.__TAURI_INTERNALS__;
       return invoke('ext_install', { source: arguments[0] })
         .then(({ id }) => invoke('ext_set_enabled', { id, enabled: true }))`,
      old,
    );
    await driver.click('button[aria-label="Refresh"]');
    await has(`${section('Installed')} ${card(id)}`, '0.9.0');
    const shows = (text) =>
      driver.waitFor(
        `return document.querySelector('.view-lines').textContent
           .replaceAll('\\u00a0', ' ') === arguments[0]`,
        { args: [text], what: `the editor showing "${text}"` },
      );
    await runCommand('Base64: Encode Selection');
    await shows('the old code');

    await driver.click(`${card(id)} button`, 'Update to 1.0.0');
    await dialog('Update Encode and Decode to 1.0.0?');
    await driver.click('.dialog button', 'Update');
    await has(`${card(id)} .extension-title`, '1.0.0');
    await noDialog();
    await driver.click('.view-lines');
    await driver.press(Key.Control, 'a');
    await runCommand('Base64: Encode Selection');
    await shows(Buffer.from('the old code').toString('base64'));
  });

  it('has not logged any errors', long, async () => {
    const errors = await driver.execute('return window.__errors');
    const clipboardNoise = /NotAllowedError: The request is not allowed|^Canceled: Canceled$/;
    assert.deepEqual(
      errors.filter((error) => !clipboardNoise.test(error)),
      [],
    );
  });

  it('still opens a window when it is started again', long, async () => {
    const windows = () =>
      driver.execute(`return window.__TAURI_INTERNALS__.invoke('plugin:window|get_all_windows')`);
    assert.equal((await windows()).length, 1);
    await startAgain(app.project);
    await eventually(async () => assert.equal((await windows()).length, 2), 'a second window');
  });
});
