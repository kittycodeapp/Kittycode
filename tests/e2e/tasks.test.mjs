/** Tasks in the real app. Needs npm and debugpy. */
import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eventually, launch } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;
const long = { timeout: 90000 };
const inProject = (name) => join(app.project, name);
const exists = (name) =>
  access(inProject(name)).then(
    () => true,
    () => false,
  );
// Windows ends lines its own way, and its Command Prompt, which npm uses, keeps the space
// before a `>`.
const written = (name, expected) =>
  eventually(async () => {
    const text = await readFile(inProject(name), 'utf8');
    assert.equal(text.replace(/ ?\r\n/g, '\n'), expected);
  }, name);

const has = (selector, text) =>
  driver.waitFor(
    `const [s, t] = arguments;
     return [...document.querySelectorAll(s)]
       .some((el) => el.textContent.replaceAll('\\u00a0', ' ').includes(t))`,
    { args: [selector, text], what: `${selector} with "${text}"`, timeout: 30000 },
  );

async function pick(command, entry) {
  await driver.press(Key.Control, Key.Shift, 'p');
  await driver.waitForSelector('.palette');
  await driver.type(command);
  await has('.palette-row', command);
  await driver.press(Key.Enter);
  await driver.waitFor(
    `return document.querySelector('.palette .field')?.placeholder === 'Run task'`,
  );
  await driver.type(entry);
  await driver.waitFor(
    `return document.querySelector('.palette-row')?.textContent.includes(arguments[0])`,
    { args: [entry] },
  );
  await driver.press(Key.Enter);
}

async function startDebugging(name) {
  await driver.press(Key.Control, Key.Shift, 'd');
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
  await driver.press(Key.F5);
}

describe('tasks', () => {
  before(async () => {
    app = await launch();
    driver = app.driver;
    await driver.waitForSelector('.activity-bar');
    await driver.click('.dialog button', 'Browse without trust');
    await mkdir(inProject('.kittycode'));
    await writeFile(
      inProject('.kittycode/tasks.json'),
      JSON.stringify({
        version: '2.0.0',
        tasks: [
          {
            label: 'Build it',
            type: 'shell',
            command: 'echo built > built.txt',
            group: { kind: 'build', isDefault: true },
          },
          {
            label: 'Quoting',
            command: "printf '%s\\n' > quoted.txt",
            // PowerShell has no printf. This too writes each argument on a line of its own.
            windows: { command: 'Write-Output > quoted.txt' },
            args: ['two words', '$(x)'],
          },
          { label: 'Prepare', command: 'echo ready > prepared.txt' },
        ],
      }),
    );
    await writeFile(
      inProject('package.json'),
      JSON.stringify({ scripts: { 'say; touch pwned': 'echo said > said.txt' } }),
    );
    const python = (name, preLaunchTask) => ({
      name,
      type: 'debugpy',
      request: 'launch',
      program: '${workspaceFolder}/scripts/stats.py',
      preLaunchTask,
    });
    await writeFile(
      inProject('.kittycode/launch.json'),
      JSON.stringify({
        configurations: [python('After a task', 'Prepare'), python('Names nothing', 'Nope')],
      }),
    );
  });
  after(async () => {
    await app?.close();
  });

  it('runs nothing from the folder before it is trusted', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'b');
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Browse without trust');
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(await exists('built.txt'), false);
  });

  it('runs the default build task with its shortcut', long, async () => {
    await driver.press(Key.Control, Key.Shift, 'b');
    await driver.click('.dialog button', 'Trust folder');
    await written('built.txt', 'built\n');
    await has('.panel', 'Build it');
  });

  it('passes arguments and script names on as they are', long, async () => {
    await pick('Tasks: Run Task', 'Quoting');
    await written('quoted.txt', 'two words\n$(x)\n');
    await pick('Tasks: Run Task', 'npm: say');
    await written('said.txt', 'said\n');
    assert.equal(await exists('pwned'), false);
  });

  it('runs the task a debug configuration asks for first', long, async () => {
    await startDebugging('After a task');
    await written('prepared.txt', 'ready\n');
    await driver.press(Key.Control, Key.Shift, 'y');
    await has('.debug-output', 'mean naps');
    await driver.waitFor(`return !document.querySelector('.status-bar.debugging')`);

    await startDebugging('Names nothing');
    await has('.toast', 'no task named');
  });
});
