/** Extensions in the real app: what they can do, and above all what they cannot. */
import assert from 'node:assert/strict';
import { access, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { here, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
const long = { timeout: 90000 };
const examples = resolve(here, '../../examples/extensions');

const has = (selector, text) =>
  driver.waitFor(
    `const [s, t] = arguments;
     return [...document.querySelectorAll(s)]
       .some((el) => el.textContent.replaceAll('\\u00a0', ' ').includes(t))`,
    { args: [selector, text], what: `${selector} with "${text}"` },
  );

const install = (source) =>
  driver.execute(
    `return window.__TAURI_INTERNALS__.invoke('ext_install', { source: arguments[0] })
       .then((installed) => installed.id)`,
    source,
  );

const card = (id) => `.extension-card[data-extension="${id}"]`;

async function refresh() {
  await driver.click('button[aria-label="Refresh"]');
}

async function enable(id) {
  await driver.click(`${card(id)} button`, 'Enable');
  await driver.waitForSelector('.dialog');
  const text = await driver.execute(`return document.querySelector('.dialog').textContent`);
  await driver.click('.dialog button', 'Enable');
  await driver.waitForSelector(`${card(id)}[data-enabled="true"]`);
  return text;
}

/** In the list, the rarer actions sit behind the gear of an extension. */
async function disable(id) {
  await driver.click(`${card(id)} button[aria-label^="Manage"]`);
  await driver.click('.context-menu button', 'Disable');
  await driver.waitForSelector(`${card(id)}[data-enabled="false"]`);
}

async function probes(channel) {
  // The shortcut toggles, so it is only used while the view is closed.
  if (!(await driver.execute(`return !!document.querySelector('.log')`)))
    await driver.press(Key.Control, Key.Shift, 'u');
  await driver.waitFor(
    `const select = document.querySelector('select[aria-label="Output channel"]');
     if (!select || ![...select.options].some((o) => o.value === arguments[0])) return false;
     const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
     set.call(select, arguments[0]);
     select.dispatchEvent(new Event('change', { bubbles: true }));
     return true;`,
    { args: [channel], what: `the output channel ${channel}` },
  );
  await has('.log', 'probe run complete');
  const text = await driver.execute(`return document.querySelector('.log').textContent`);
  return Object.fromEntries(
    [...text.matchAll(/probe (.+): (ALLOWED|blocked)/g)].map((m) => [m[1], m[2]]),
  );
}

async function runCommand(title) {
  await driver.press(Key.Control, Key.Shift, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(title);
  await has('.palette-row', title);
  await driver.press(Key.Enter);
  await driver.waitFor(`return !document.querySelector('.palette')`);
}

const exists = (path) =>
  access(path).then(
    () => true,
    () => false,
  );

/** Where the hostile extension tries to import from. It would answer, if a request arrived. */
const received = [];
const elsewhere = createServer((request, response) => {
  received.push(request.url);
  response.writeHead(200, {
    'content-type': 'text/javascript',
    'access-control-allow-origin': '*',
  });
  response.end('export default 1;');
});

describe('extensions', () => {
  before(async () => {
    await new Promise((resolve) => elsewhere.listen(47613, '127.0.0.1', resolve));
    // Without this, silence could also mean that nothing listens.
    assert.equal((await fetch('http://127.0.0.1:47613/ready')).status, 200);
    assert.deepEqual(received.splice(0), ['/ready']);
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.activity-bar');
    const outside = dirname(app.project);
    await writeFile(join(outside, 'outside.txt'), 'not part of the project');
    await symlink(join(outside, 'outside.txt'), join(app.project, 'link.txt'));
    await mkdir(join(app.project, '.vscode'));
    await writeFile(join(app.project, 'names.txt'), 'pear\nApple\nbanana\n');
    // Extensions are chosen by the user, not by the folder, so they work without trusting it.
    await driver.click('.dialog button', 'Browse without trust');
    await driver.press(Key.Control, Key.Shift, 'x');
    await driver.waitForSelector('.extensions-view');
  });
  after(async () => {
    await driver?.screenshot(join(output, 'extensions.png')).catch(() => {});
    await app?.close();
    elsewhere.close();
  });

  it('keeps code without permissions inside its sandbox', long, async () => {
    for (const name of ['hostile', 'files']) await install(join(here, 'extensions', name));
    await refresh();
    assert.match(await enable('test.hostile'), /no permissions/);
    const results = await probes('Extension: Hostile');
    assert.ok(Object.keys(results).length >= 20, JSON.stringify(results));
    assert.deepEqual(
      Object.entries(results).filter(([, result]) => result === 'ALLOWED'),
      [],
    );
    for (const file of ['pwned.txt', 'pwned-raw.txt'])
      assert.equal(await exists(join(app.project, file)), false, file);
    assert.deepEqual(received, [], 'requests that left the sandbox');
  });

  it('does not let an extension take over a command', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.waitForSelector('.palette');
    await driver.type('Hijacked');
    await has('.palette', 'No');
    await driver.press(Key.Escape);
  });

  it('confines file access to the open folder', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'x');
    assert.match(await enable('test.files'), /Create and change files/);
    const results = await probes('Extension: Files');
    assert.deepEqual(results, {
      'read inside': 'ALLOWED',
      'write inside': 'ALLOWED',
      'read parent': 'blocked',
      'read absolute': 'blocked',
      'read link': 'blocked',
      'write parent': 'blocked',
      'write git hook': 'blocked',
      'write launch config': 'blocked',
      'read editor': 'blocked',
    });
    assert.equal(await readFile(join(app.project, 'generated.txt'), 'utf8'), 'made by a test');
    for (const file of ['../escaped.txt', '.git/hooks/pre-commit', '.vscode/launch.json'])
      assert.equal(await exists(join(app.project, file)), false, file);
  });

  it('runs a command that changes the editor, with its setting', long, async () => {
    await install(join(examples, 'text-tools'));
    await driver.press(Key.Control, Key.Shift, 'x');
    await refresh();
    const asked = await enable('examples.text-tools');
    assert.match(asked, /Change the text/);

    await driver.press(Key.Control, 'p');
    await driver.waitForSelector('.palette');
    await driver.type('names.txt');
    await driver.waitFor(
      `return document.querySelector('.palette-row')?.textContent.includes('names.txt')`,
    );
    await driver.press(Key.Enter);
    await has('.view-line', 'banana');
    await driver.press(Key.Control, 'a');
    await runCommand('Sort Selected Lines');
    await driver.waitFor(
      `const lines = [...document.querySelectorAll('.view-line')]
         .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
         .map((el) => el.textContent);
       return lines.join('|').startsWith('Apple|banana|pear')`,
      { what: 'the sorted lines' },
    );
    await runCommand('Count Words');
    await has('.toast', '3 words');

    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Extensions');
    await has('.settings-page', 'Text Tools: Ignore case when sorting');
  });

  it('adds a theme, and removes everything again when disabled', long, async () => {
    await install(join(examples, 'sunrise-theme'));
    await driver.press(Key.Control, Key.Shift, 'x');
    await refresh();
    await enable('examples.sunrise');
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', 'Themes');
    await driver.click('.theme-card[data-theme-id="sunrise"]');
    await driver.waitFor(`return document.documentElement.dataset.theme === 'sunrise'`);
    await driver.screenshot(join(output, 'extension-theme.png'));

    await driver.press(Key.Control, Key.Shift, 'x');
    await disable('examples.sunrise');
    await driver.waitFor(`return document.documentElement.dataset.theme === 'glass-pink'`);
    await has('.status-bar', 'Glass Pink');
    await disable('examples.text-tools');
    await has(`${card('examples.text-tools')} button`, 'Enable');
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.waitForSelector('.palette');
    await driver.type('Sort Selected Lines');
    await has('.palette', 'No');
    await driver.press(Key.Escape);
  });
});
