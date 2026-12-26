import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { eventually, launch, output } from './harness.mjs';
import { Key } from './webdriver.mjs';

let app;
let driver;

const git = (...args) =>
  execFileSync('git', ['-C', app.project, ...args], { encoding: 'utf8' }).trim();
const text = (selector) =>
  driver.execute('return document.querySelector(arguments[0])?.textContent ?? ""', selector);

describe('search and git', { concurrency: false }, () => {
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

  it('searches the whole workspace', async () => {
    await driver.press(Key.Control, Key.Shift, 'f');
    await driver.waitForSelector('.search-view input[name=search]');
    await driver.type('naps');
    await driver.waitFor(
      `return /\\d+ results in 3 files/.test(document.querySelector('.search-status')?.textContent)`,
    );
    await driver.click('.list-row.match', 'mean naps');
    await driver.waitFor(
      `return document.querySelector('.monaco-editor')?.textContent.includes('mean')`,
    );
    assert.match(await text('.status-bar'), /Ln 11, Col 22 \(4 selected\)/);
  });

  it('replaces in all files after confirmation', async () => {
    await driver.click('[aria-label="Toggle replace"]');
    await driver.click('input[name=replace]');
    await driver.type('snoozes');
    await driver.click('[aria-label="Replace all"]');
    await driver.click('.dialog button', 'Replace');
    await eventually(async () => {
      const source = await readFile(join(app.project, 'web/app.ts'), 'utf8');
      assert.match(source, /snoozes: number/);
      assert.doesNotMatch(source, /naps/);
    }, 'replacement written');
    // The open editor follows the file on disk.
    await driver.waitFor(
      `return document.querySelector('.monaco-editor')?.textContent.includes('snoozes')`,
    );
  });

  it('lists changes and shows a diff', async () => {
    await driver.press(Key.Control, Key.Shift, 'g');
    await driver.waitFor(`return document.querySelectorAll('.change-row').length === 3`);
    await driver.click('.change-row[data-path="web/app.ts"] .change-name');
    await driver.waitForSelector('.monaco-diff-editor');
    await driver.waitFor(
      `const t = document.querySelector('.monaco-diff-editor').textContent;
       return t.includes('naps') && t.includes('snoozes')`,
    );
    await driver.screenshot(join(output, 'diff.png'));
  });

  it('stages and commits', async () => {
    await driver.click('[aria-label="Stage all"]');
    await eventually(async () => assert.equal(git('diff', '--name-only'), ''), 'staged');
    await driver.click('.commit-message');
    await driver.type('Rename naps to snoozes');
    await driver.press(Key.Control, Key.Enter);
    await eventually(
      async () => assert.equal(git('log', '-1', '--format=%s'), 'Rename naps to snoozes'),
      'commit',
    ).catch(async (error) => {
      // A dialog or a notification says why; without it this failure cannot be told apart.
      const said = await driver.execute(
        `return [...document.querySelectorAll('.dialog, .toast')].map((e) => e.textContent)`,
      );
      await driver.screenshot(join(output, 'commit-failed.png'));
      throw new Error(`${error.message}\nThe window says: ${JSON.stringify(said)}`);
    });
    await driver.waitFor(`return document.querySelectorAll('.change-row').length === 0`);
  });

  it('marks changed lines in the gutter', async () => {
    await driver.press(Key.Control, 'p');
    await driver.type('README');
    await driver.waitFor(
      `return document.querySelector('.palette-row')?.textContent.includes('README')`,
    );
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return document.querySelector('.monaco-editor')?.textContent.includes('tiny')`,
    );
    await driver.press(Key.Control, Key.End);
    await driver.type('one more line');
    await driver.waitForSelector('.gutter-change');
    await driver.press(Key.Control, 's');
  });

  it('creates and switches branches', async () => {
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.type('create branch');
    await driver.press(Key.Enter);
    await driver.waitForSelector('.dialog input');
    await driver.type('feature/e2e');
    await driver.press(Key.Enter);
    await eventually(
      async () => assert.equal(git('branch', '--show-current'), 'feature/e2e'),
      'new',
    );
    await driver.waitFor(
      `return document.querySelector('.status-bar').textContent.includes('feature/e2e')`,
    );
  });

  it('resolves merge conflicts from the editor', async () => {
    const readme = join(app.project, 'README.md');
    git('commit', '-qam', 'branch change');
    git('switch', '-q', 'main');
    await writeFile(readme, '# Demo\n\nChanged on main.\n');
    git('commit', '-qam', 'main change');
    await driver.press(Key.Control, Key.Shift, 'p');
    await driver.type('merge branch');
    await driver.press(Key.Enter);
    await driver.waitFor(
      `return [...document.querySelectorAll('.palette-row')].some((r) => r.textContent.includes('feature/e2e'))`,
    );
    await driver.type('feature');
    await driver.press(Key.Enter);
    await driver.press(Key.Control, Key.Shift, 'g');
    await driver.click('section[aria-label="Merge Conflicts"] .change-name', 'README.md');
    await driver.click('.codelens-decoration a', 'Accept Both Changes', { pointer: true });
    await eventually(async () => {
      await driver.press(Key.Control, 's');
      const merged = await readFile(readme, 'utf8');
      assert.doesNotMatch(merged, /<<<<<<<|>>>>>>>/);
      assert.match(merged, /Changed on main[\s\S]*one more line/);
    }, 'resolved');
  });
});
