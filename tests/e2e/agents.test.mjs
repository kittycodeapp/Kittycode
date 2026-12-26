/** The AI view in the real app, with stand-ins for the providers' programs. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
    // Claude is "installed" and not signed in yet. What it is started with shows in its terminal.
    await writeFile(
      join(programs, 'claude'),
      `#!/bin/sh
if [ "$1 $2" = "auth status" ]; then
  # Slow to say yes, as a real program can be: the view must not guess in the meantime.
  if [ -f "$HOME/claude-signed-in" ]; then sleep 3; echo '{"loggedIn": true}'; else echo '{"loggedIn": false}'; fi
  exit 0
fi
echo "stand-in args=[$*] dir=$(basename "$PWD")"
if [ "$1" = auth ]; then
  # The first try is refused, as when the browser page is closed.
  if [ ! -f "$HOME/claude-tried" ]; then touch "$HOME/claude-tried"; exit 1; fi
  touch "$HOME/claude-signed-in"
  # A marked link, as Claude prints its sign-in address.
  printf '\\033]8;;https://example.com/signin\\033\\\\Open-the-sign-in-page\\033]8;;\\033\\\\\\n'
  exit 0
fi
read line
echo "you said $line"
`,
    );
    // What the installer below puts in place.
    await writeFile(
      join(programs, 'codex.stub'),
      `#!/bin/sh
if [ "$1 $2" = "login status" ]; then [ -f "$HOME/codex-signed-in" ]; exit; fi
if [ "$1" = login ]; then echo "stand-in signs in to codex"; touch "$HOME/codex-signed-in"; fi
`,
    );
    // Stands in for the download of an installer, which is silent for a while, as curl -s is.
    // What it prints then "installs" Codex. Copilot's download fails.
    await writeFile(
      join(programs, 'curl'),
      `#!/bin/sh
case "$2" in *gh.io*) echo "curl: (22) not there" >&2; exit 22 ;; esac
sleep 11
cat <<'INSTALLER'
# As Codex's installer does, unless told not to: it would wait here for an answer.
if [ "$CODEX_NON_INTERACTIVE" != 1 ]; then printf 'Start Codex now? [y/N] '; read answer </dev/tty; fi
# As Copilot's does when its folder is not on the PATH.
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) printf 'Add it to your PATH? [y/N] '; read answer </dev/tty ;; esac
mkdir -p "$HOME/.local/bin"
cp "$HOME/codex.stub" "$HOME/.local/bin/codex"
chmod +x "$HOME/.local/bin/codex"
INSTALLER
`,
    );
    // Stands in for the program that opens the browser.
    await writeFile(join(programs, 'xdg-open'), '#!/bin/sh\necho "$1" >> "$HOME/opened"\n');
    for (const name of ['claude', 'curl', 'xdg-open']) await chmod(join(programs, name), 0o755);
    // The installer runs in a login shell, whose configuration may set the PATH anew, as
    // Debian's does, without the folder the programs are installed into.
    await writeFile(join(programs, '.profile'), `PATH="${programs}:/usr/bin:/bin"\n`);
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

  it('lists the agents and whether they are connected', long, async () => {
    await driver.click(activity);
    await driver.waitForSelector('.agent');
    await driver.waitFor(
      `return document.querySelector('.agent[data-agent="claude"]')
         .textContent.includes('Not connected yet')`,
      { what: 'Claude to say that it is not signed in' },
    );
    assert.deepEqual(await rows(), {
      claude: 'Connect',
      codex: 'Connect',
      copilot: 'Connect',
      cursor: 'Connect',
      antigravity: 'Connect',
    });
    const width = await driver.execute(
      `return document.querySelector('.sidebar-slot').getBoundingClientRect().width`,
    );
    assert.ok(width >= 400, `the view is ${width} wide`);
    await driver.screenshot(join(output, 'agents.png'));
  });

  it('shows the command before installing anything', long, async () => {
    await driver.click('.agent[data-agent="codex"] button', 'Connect');
    await driver.waitForSelector('.dialog');
    const text = await driver.execute(`return document.querySelector('.dialog').textContent`);
    assert.match(text, /curl -fsSL https:\/\/chatgpt\.com\/codex\/install\.sh \| sh/);
    assert.match(text, /After that you sign in with your ChatGPT account/);
    await driver.click('.dialog button', 'Cancel');
    await driver.waitFor(`return !document.querySelector('.dialog')`);
    assert.equal(await driver.execute(`return !!document.querySelector('.agent-run')`), false);
  });

  it('says what goes on while the installer is silent, then signs in', long, async () => {
    await driver.click('.agent[data-agent="codex"] button', 'Connect');
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Install');
    // Never an empty box: the command and the step are there from the start.
    await terminalShows('$ curl -fsSL https://chatgpt.com/codex/install.sh | sh');
    await driver.waitFor(
      `return document.querySelector('.agent-progress')?.textContent.includes('Installing ChatGPT')`,
    );
    await driver.waitFor(
      `return document.querySelector('.agent-progress')?.textContent.includes('shows no progress')`,
      { what: 'the hint about a silent download', timeout: 30000 },
    );
    await driver.screenshot(join(output, 'agents-installing.png'));
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('Connected to ChatGPT')`,
      { what: 'the sign-in after the installation', timeout: 30000 },
    );
    await terminalShows('stand-in signs in to codex');
    await driver.click('button[aria-label="Stop and close"]');
    await driver.waitForSelector('.agent-list');
    await driver.waitFor(
      `return document.querySelector('.agent[data-agent="codex"] .agent-connected')`,
      { what: 'ChatGPT to be listed as connected' },
    );
    assert.equal((await rows()).codex, 'Open');
  });

  it('says so when a download fails', long, async () => {
    await driver.click('.agent[data-agent="copilot"] button', 'Connect');
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Install');
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('was not found')`,
    );
    await terminalShows('curl: (22) not there');
    await driver.click('button[aria-label="Stop and close"]');
    await driver.waitForSelector('.agent-list');
    assert.equal((await rows()).copilot, 'Connect');
  });

  it('signs in with the provider’s own command, and can try again', long, async () => {
    await driver.click('.agent[data-agent="claude"] button', 'Connect');
    await terminalShows('stand-in args=[auth login]');
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('did not finish')`,
    );
    await driver.execute(`
      window.__ended = [];
      new MutationObserver(() => {
        const text = document.querySelector('.agent-ended span')?.textContent;
        if (text && window.__ended.at(-1) !== text) window.__ended.push(text);
      }).observe(document.querySelector('.sidebar-slot'),
        { subtree: true, childList: true, characterData: true });`);
    await driver.click('.agent-ended button', 'Try again');
    await driver.waitFor(
      `return document.querySelector('.agent-ended')?.textContent.includes('Connected to Claude')`,
    );
    const said = await driver.execute(`return window.__ended`);
    assert.deepEqual(said.slice(said.indexOf('Checking…')), ['Checking…', 'Connected to Claude.']);
    await driver.screenshot(join(output, 'agents-connected.png'));
  });

  it('opens a link that the program marked', long, async () => {
    const [x, y] = await driver.waitFor(
      `const row = [...document.querySelectorAll('.agent-run .xterm-rows > div')]
         .find((line) => line.textContent.startsWith('Open-the-sign-in-page'));
       if (!row) return null;
       const box = row.getBoundingClientRect();
       return [box.left + 30, box.top + box.height / 2];`,
      { what: 'the marked link' },
    );
    const at = { x: Math.round(x), y: Math.round(y) };
    // The pointer first rests on the link: xterm looks for one where it moves.
    await driver.actions([
      {
        type: 'pointer',
        id: 'mouse',
        actions: [
          { type: 'pointerMove', duration: 0, x: at.x - 8, y: at.y },
          { type: 'pointerMove', duration: 60, ...at },
          { type: 'pause', duration: 300 },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ]);
    const deadline = Date.now() + 10000;
    let opened = '';
    while (!opened && Date.now() < deadline) {
      opened = await readFile(join(programs, 'opened'), 'utf8').catch(() => '');
      await new Promise((done) => setTimeout(done, 200));
    }
    assert.equal(opened.trim(), 'https://example.com/signin');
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
