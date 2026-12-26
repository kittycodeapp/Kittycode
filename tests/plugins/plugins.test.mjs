/** The marketplace's own plugins, and the rules every submitted one is held to. */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { checkPlugin, packed } from '../../scripts/plugin-rules.mjs';
import { build, check, readPlugin, root } from '../../scripts/plugins.mjs';

const folders = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
/** The project's own. A submitted plugin is checked, but its code is never run here. */
const own = folders.filter((name) => name.startsWith('kittycode.'));

/** Runs a plugin's command the way the app does, on a pretend editor. */
async function run(plugin, command, { text = '', selected = '', languageId = 'plaintext' } = {}) {
  const commands = new Map();
  const result = { messages: [] };
  const say = (message) => void result.messages.push(message);
  const kittycode = {
    commands: { registerCommand: (id, action) => commands.set(id, action) },
    window: { showInformationMessage: say, showWarningMessage: say, showErrorMessage: say },
    editor: {
      getActiveDocument: async () => ({ text, selectedText: selected, languageId }),
      replaceSelection: async (value) => void (result.selection = value),
      replaceDocument: async (value) => void (result.document = value),
    },
  };
  const module = { exports: {} };
  const code = await readFile(join(root, plugin, 'main.js'), 'utf8');
  new Function('kittycode', 'module', 'exports', code)(kittycode, module, module.exports);
  module.exports.activate();
  await commands.get(`${plugin}.${command}`)();
  return result;
}

describe('every plugin of the marketplace', () => {
  for (const plugin of folders)
    it(`${plugin} follows the rules`, async () => {
      assert.deepEqual((await check(join(root, plugin))).errors, []);
    });
});

describe('the starter plugins', () => {
  for (const plugin of own)
    it(`${plugin} follows the rules and registers what it declares`, async () => {
      const { errors, warnings, manifest } = await check(join(root, plugin));
      assert.deepEqual([errors, warnings], [[], []]);
      // A plugin without code, which only switches something on, declares no commands.
      for (const { command } of manifest.contributes?.commands ?? [])
        await run(plugin, command.slice(plugin.length + 1));
    });

  it('formats, minifies and sorts JSON', async () => {
    const json = 'kittycode.json-tools';
    const selected = '{"b":[{"d":1,"c":2}],"a":3}';
    assert.equal(
      (await run(json, 'sortKeys', { selected })).selection,
      JSON.stringify({ a: 3, b: [{ c: 2, d: 1 }] }, null, 2),
    );
    assert.equal((await run(json, 'minify', { text: '{ "a": 1 }\n' })).document, '{"a":1}\n');
    const broken = await run(json, 'format', { text: '{' });
    assert.equal(broken.document, undefined);
    assert.match(broken.messages[0], /not valid JSON/);
  });

  it('encodes and decodes text beyond ASCII', async () => {
    const codec = 'kittycode.encode-decode';
    const selected = 'Grüße 🐈';
    const encoded = (await run(codec, 'base64Encode', { selected })).selection;
    assert.equal(encoded, Buffer.from(selected).toString('base64'));
    assert.equal((await run(codec, 'base64Decode', { selected: encoded })).selection, selected);
    assert.equal((await run(codec, 'urlDecode', { selected: 'a%20b' })).selection, 'a b');
    assert.match((await run(codec, 'urlDecode', { selected: '%' })).messages[0], /cannot/);
  });

  it('renames between styles, line by line', async () => {
    const cases = 'kittycode.case-converter';
    const to = async (style, selected) => (await run(cases, style, { selected })).selection;
    assert.equal(await to('camel', 'HTTPServer_url'), 'httpServerUrl');
    assert.equal(await to('snake', '  fooBar\n  Baz Qux\n'), '  foo_bar\n  baz_qux\n');
    assert.equal(await to('pascal', 'user-id'), 'UserId');
    assert.equal(await to('kebab', 'größe2Max'), 'größe2-max');
    assert.equal(await to('constant', 'maxRetries'), 'MAX_RETRIES');
  });

  it('writes a table of contents once and keeps it up to date', async () => {
    const markdown = 'kittycode.markdown-tools';
    const toc = async (text) =>
      (await run(markdown, 'toc', { text, languageId: 'markdown' })).document;
    const text = '# Title\n\n## One `two`\n\n```\n## code\n```\n\n### Three\n\n## One two\n';
    const once = await toc(text);
    assert.match(
      once,
      /# Title\n\n<!-- toc -->\n\n- \[One two\]\(#one-two\)\n {2}- \[Three\]\(#three\)\n- \[One two\]\(#one-two-1\)\n\n<!-- \/toc -->\n/,
    );
    assert.equal(await toc(once), undefined);
    assert.match(await toc(once.replace('### Three', '### Four')), /\[Four\]\(#four\)/);
  });

  it('lines up tables outside of code', async () => {
    const format = async (text) =>
      (await run('kittycode.markdown-tools', 'formatTables', { text, languageId: 'markdown' }))
        .document;
    assert.equal(
      await format('a|bbbbb\n:-|-:\n1|2\n\n```\nx|y\n-|-\n```\n'),
      '| a   | bbbbb |\n| :-- | ----: |\n| 1   | 2     |\n\n```\nx|y\n-|-\n```\n',
    );
  });
});

const good = () => ({
  'extension.json': JSON.stringify({
    publisher: 'someone',
    name: 'thing',
    version: '1.0.0',
    displayName: 'Thing',
    description: 'Does a thing.',
    license: 'MIT',
    engines: { kittycode: '>=0.1.0' },
    main: 'main.js',
    permissions: [],
    contributes: { commands: [{ command: 'someone.thing.go', title: 'Go' }] },
  }),
  'main.js': 'exports.activate = () => {};\n',
});

const changed = (change) => {
  const files = good();
  const manifest = JSON.parse(files['extension.json']);
  change(manifest);
  return { ...files, 'extension.json': JSON.stringify(manifest) };
};

describe('the rules', () => {
  it('accept a plain plugin', () => {
    assert.deepEqual(checkPlugin(good()).errors, []);
  });

  it('refuse what the app would refuse or nobody can review', () => {
    const bad = {
      'no manifest': { 'main.js': '' },
      'broken manifest': { ...good(), 'extension.json': '{' },
      'unknown key': changed((m) => (m.scripts = {})),
      'bad name': changed((m) => (m.name = 'Thing')),
      'bad version': changed((m) => (m.version = '1.0')),
      'no description': changed((m) => delete m.description),
      'no license': changed((m) => delete m.license),
      'unknown permission': changed((m) => (m.permissions = ['network'])),
      'missing main': changed((m) => (m.main = 'other.js')),
      'foreign command': changed((m) => (m.contributes.commands[0].command = 'editor.save')),
      'missing theme': changed((m) => (m.contributes.themes = [{ path: 'dark.json' }])),
      'path out of the folder': { ...good(), '../x.js': '' },
      'hidden file': { ...good(), '.env': '' },
      'device name': { ...good(), 'con.js': '' },
      'other kind of file': { ...good(), 'run.sh': '' },
      'same name but for case': { ...good(), 'Main.js': '' },
      'minified code': { ...good(), 'main.js': `let a=${'1+'.repeat(600)}1` },
      binary: { ...good(), 'data.txt': '\0' },
    };
    for (const [what, files] of Object.entries(bad))
      assert.notDeepEqual(checkPlugin(files).errors, [], what);
  });

  it('accept no list where a text belongs', () => {
    for (const change of [
      { publisher: ['someone'] },
      { name: ['thing'] },
      { version: ['1.0.0'] },
      { main: ['main.js'] },
      { engines: { kittycode: ['>=0.1.0'] } },
      { permissions: [['editor.read']] },
    ]) {
      const files = good();
      const manifest = { ...JSON.parse(files['extension.json']), ...change };
      files['extension.json'] = JSON.stringify(manifest);
      assert.notDeepEqual(checkPlugin(files).errors, [], JSON.stringify(change));
    }
  });

  it('point out what a reviewer should look at', () => {
    const files = changed((m) => (m.permissions = ['workspace.write']));
    files['main.js'] = 'eval("1");\n';
    assert.equal(checkPlugin(files).warnings.length, 2);
  });
});

describe('packing', () => {
  it('gives the same bytes for the same files, in any order', () => {
    const files = good();
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    assert.deepEqual(packed(files), packed(reversed));
  });

  it('never changes a package that was published', async () => {
    const out = await mkdtemp(join(tmpdir(), 'kittycode-plugins-'));
    const first = await build(out);
    assert.equal(first.added.length, folders.length);
    const published = { extensions: first.entries };
    assert.deepEqual((await build(out, published)).added, []);
    published.extensions[0].sha256 = '0'.repeat(64);
    await assert.rejects(build(out, published), /needs a version above/);
  });

  it('reads plugin folders as they are', async () => {
    const files = await readPlugin(join(root, 'kittycode.case-converter'));
    assert.deepEqual(Object.keys(files).sort(), ['extension.json', 'main.js']);
  });
});
