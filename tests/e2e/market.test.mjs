/** "Add to KittyCode" in the real app, with a marketplace that this test serves itself. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { build } from '../../scripts/plugins.mjs';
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
      try {
        const file = await readFile(join(packages, basename(request.url)));
        response.end(file);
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

  it('still opens a window when it is started again', long, async () => {
    const windows = () =>
      driver.execute(`return window.__TAURI_INTERNALS__.invoke('plugin:window|get_all_windows')`);
    assert.equal((await windows()).length, 1);
    await startAgain(app.project);
    await eventually(async () => assert.equal((await windows()).length, 2), 'a second window');
  });
});
