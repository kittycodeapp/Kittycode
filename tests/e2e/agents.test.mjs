/** The AI view in the real app, with stand-ins for the providers' programs. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
let programs;
const long = { timeout: 90000 };
// The stand-ins are shell scripts.
const skip = process.platform === 'win32' && 'needs a Unix shell';

const rows = () =>
  driver.execute(`return Object.fromEntries([...document.querySelectorAll('.agent')]
    .map((row) => [row.dataset.agent, row.querySelector('.button').textContent]))`);
const terminalShows = (text) =>
  driver.waitFor(
    `return document.querySelector('.agent-run .xterm-rows')?.textContent
       .replaceAll('\\u00a0', ' ').includes(arguments[0])`,
    { args: [text], what: `the agent's terminal to show "${text}"` },
  );
const activity = 'button[aria-label="AI Agents"]';

describe('the AI agents', { skip }, () => {
  before(async () => {
    if (skip) return;
    programs = await mkdtemp(join(tmpdir(), 'kittycode-agents-'));
    // Claude is "installed"; what it is started with shows in its terminal.
    await writeFile(
      join(programs, 'claude'),
      `#!/bin/sh
echo "stand-in args=[$*] dir=$(basename "$PWD")"
if [ "$1" = auth ]; then exit 0; fi
read line
echo "you said $line"
`,
    );
    // Stands in for the download of an installer: what it prints "installs" Codex.
    await writeFile(
      join(programs, 'curl'),
      `#!/bin/sh
cat <<'INSTALLER'
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\\necho codex\\n' > "$HOME/.local/bin/codex"
chmod +x "$HOME/.local/bin/codex"
INSTALLER
`,
    );
    for (const name of ['claude', 'curl']) await chmod(join(programs, name), 0o755);
    // The installer runs in a login shell, whose configuration may put the real curl first.
    await writeFile(join(programs, '.profile'), `PATH="${programs}:$PATH"\n`);
    // Only what the test itself needs stays on the PATH: a real agent installed on this machine
    // must not change what the view lists.
    // Not `agent`: only Cursor's program of that name counts, and /usr/bin must stay.
    const names = ['claude', 'codex', 'copilot', 'cursor-agent', 'agy'];
    const path = process.env.PATH.split(':').filter(
      (folder) => !names.some((name) => existsSync(join(folder, name))),
    );
    app = await launch({ env: { PATH: [programs, ...path].join(':'), HOME: programs } });
    driver = app.driver;
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Trust folder');
  });
  after(async () => {
    await app?.close();
    if (programs) await rm(programs, { recursive: true, force: true });
  });
  afterEach(async (t) => {
    if (t.passed === false)
      await driver?.screenshot(join(output, `failed-${t.name.replace(/\W+/g, '-')}.png`));
  });

  it('has no button until the extension is enabled', long, async () => {
    assert.equal(await driver.execute(`return !!document.querySelector('${activity}')`), false);
    // What the marketplace's extension holds: a manifest, no code.
    const source = join(programs, 'plugin');
    await mkdir(source);
    await writeFile(
      join(source, 'extension.json'),
      JSON.stringify({
        publisher: 'kittycode',
        name: 'ai-agents',
        version: '1.0.0',
        displayName: 'AI Agents',
        description: 'Switches the AI view on.',
        license: 'MIT',
        engines: { kittycode: '>=0.5.1' },
      }),
    );
    await driver.execute(
      `return window.__TAURI_INTERNALS__.invoke('ext_install', { source: arguments[0] })
         .then((installed) =>
           window.__TAURI_INTERNALS__.invoke('ext_set_enabled',
             { id: installed.id, enabled: true }))`,
      source,
    );
    await driver.click('.activity-bar button[aria-label="Extensions"]');
    await driver.click('button[aria-label="Refresh"]');
    await driver.waitForSelector(activity);
  });

  it('lists the agents and which are installed', long, async () => {
    await driver.click(activity);
    await driver.waitForSelector('.agent');
    assert.deepEqual(await rows(), {
      claude: 'Open',
      codex: 'Install',
      copilot: 'Install',
      cursor: 'Install',
      antigravity: 'Install',
    });
    const width = await driver.execute(
      `return document.querySelector('.sidebar-slot').getBoundingClientRect().width`,
    );
    assert.ok(width >= 400, `the view is ${width} wide`);
    await driver.screenshot(join(output, 'agents.png'));
  });

  it('shows the command before installing anything', long, async () => {
    await driver.click('.agent[data-agent="codex"] button', 'Install');
    await driver.waitForSelector('.dialog');
    const text = await driver.execute(`return document.querySelector('.dialog').textContent`);
    assert.match(text, /curl -fsSL https:\/\/chatgpt\.com\/codex\/install\.sh \| sh/);
    await driver.click('.dialog button', 'Cancel');
    await driver.waitFor(`return !document.querySelector('.dialog')`);
    assert.equal(await driver.execute(`return !!document.querySelector('.agent-run')`), false);
  });

  it('installs with the confirmed command and finds what it installed', long, async () => {
    await driver.click('.agent[data-agent="codex"] button', 'Install');
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Install');
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('is installed')`,
      { what: 'the installed agent to be found', timeout: 30000 },
    );
    assert.equal(
      await driver.execute(`return document.querySelector('.agent-ended button').textContent`),
      'Sign in',
    );
    await driver.click('button[aria-label="Stop and close"]');
    await driver.waitForSelector('.agent-list');
    assert.equal((await rows()).codex, 'Open');
  });

  it('signs in with the provider’s own command', long, async () => {
    await driver.click('.agent[data-agent="claude"] .text-button', 'Sign in');
    await terminalShows('stand-in args=[auth login]');
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('signed in')`,
    );
  });

  it('runs the agent in the open folder and types into it', long, async () => {
    await driver.click('.agent-ended button', 'Open');
    await terminalShows('stand-in args=[] dir=demo');
    await driver.click('.agent-run .xterm-screen', undefined, { pointer: true });
    // Signing in can ask for a code from the browser, which is pasted.
    await driver.execute(`return window.__TAURI_INTERNALS__.invoke(
      'plugin:clipboard-manager|write_text', { text: 'hello' })`);
    await driver.press(Key.Control, Key.Shift, 'v');
    await terminalShows('hello');
    await driver.type('\n');
    await terminalShows('you said hello');
    await driver.screenshot(join(output, 'agents-running.png'));
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('has ended')`,
    );
  });

  it('keeps the agent out of the terminal list', long, async () => {
    // While a terminal has the keyboard, Ctrl belongs to the program in it.
    await driver.execute(`document.activeElement.blur()`);
    await driver.press(Key.Control, '`');
    // The panel starts a shell of its own, and the agent is not one of its terminals.
    await driver.waitForSelector('.terminal-view .terminal-pane .xterm-rows');
    assert.deepEqual(
      await driver.execute(`return [
        document.querySelectorAll('.terminal-view .terminal-pane').length,
        !!document.querySelector('.terminal-list'),
        document.querySelector('.terminal-view').textContent.includes('stand-in'),
        !!document.querySelector('.agent-run .xterm'),
      ]`),
      [1, false, false, true],
    );
    await driver.click('button[aria-label="Stop and close"]');
    await driver.waitForSelector('.agent-list');
  });

  it('goes away with the extension', long, async () => {
    await driver.execute(`return window.__TAURI_INTERNALS__.invoke('ext_set_enabled',
      { id: 'kittycode.ai-agents', enabled: false })`);
    await driver.click('.activity-bar button[aria-label="Extensions"]');
    await driver.click('button[aria-label="Refresh"]');
    await driver.waitFor(`return !document.querySelector('${activity}')`);
    await driver.waitForSelector('.extensions-view');
  });
});
