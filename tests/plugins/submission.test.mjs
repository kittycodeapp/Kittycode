/** What happens to a plugin that someone submits through the issue form. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fetchPlugin,
  judge,
  parseSource,
  pullRequestBody,
  rejection,
  reviewLimit,
} from '../../scripts/submission.mjs';

const form = (url) =>
  `### Plugin repository\r\n\r\n${url}\r\n\r\n### Notes for the review\r\n\r\n-`;

const manifest = (changes = {}) =>
  JSON.stringify({
    publisher: 'ada',
    name: 'tidy',
    version: '1.0.0',
    displayName: 'Tidy',
    description: 'Tidies.',
    license: 'MIT',
    engines: { kittycode: '>=0.1.0' },
    ...changes,
  });

const ada = { login: 'Ada', id: 7 };
const nothing = { previous: undefined, publishers: {} };

describe('the address of a submission', () => {
  it('takes a repository, and a folder at a tag or commit', () => {
    assert.deepEqual(parseSource(form('https://github.com/ada/tidy')), {
      url: 'https://github.com/ada/tidy',
      owner: 'ada',
      repo: 'tidy',
      ref: 'HEAD',
      path: '',
    });
    const folder = parseSource(form('https://github.com/ada/all/tree/v1/plugins/tidy/'));
    assert.deepEqual([folder.repo, folder.ref, folder.path], ['all', 'v1', 'plugins/tidy']);
    assert.equal(parseSource(form('https://github.com/ada/tidy.git')).repo, 'tidy');
  });

  it('refuses anything else', () => {
    for (const url of [
      'http://github.com/ada/tidy',
      'https://gitlab.com/ada/tidy',
      'https://github.com/ada',
      'https://github.com/ada/..',
      'https://github.com/ada/tidy/tree/main/../..',
      'https://github.com/ada/tidy?x=$(id)',
      '_No response_',
    ])
      assert.throws(() => parseSource(form(url)), /must be a link/, url);
  });
});

describe('fetching from the repository', () => {
  const source = { owner: 'ada', repo: 'all', ref: 'HEAD', path: 'tidy' };
  const github =
    (tree, blobs = {}) =>
    async (path) => {
      if (path.includes('/commits/')) return { sha: 'c0ffee', commit: { tree: { sha: 't' } } };
      if (path.includes('/git/trees/')) return { tree, truncated: false };
      return { content: Buffer.from(blobs[path.split('/').at(-1)] ?? '').toString('base64') };
    };
  const blob = (path, sha, more = {}) => ({
    path,
    sha,
    type: 'blob',
    mode: '100644',
    size: 1,
    ...more,
  });

  it('takes the plugin files of the folder and names what it leaves', async () => {
    const tree = [
      blob('README.md', 'other'),
      blob('tidy/extension.json', 'a'),
      blob('tidy/src/main.js', 'b'),
      blob('tidy/shot.png', 'c'),
      blob('tidy/.github/workflows/x.json', 'd'),
      blob('tidy/LICENSE', 'e'),
    ];
    const found = await fetchPlugin(source, github(tree, { a: '{}', b: 'run()', e: 'MIT' }));
    assert.deepEqual(found.files, {
      'extension.json': '{}',
      'src/main.js': 'run()',
      LICENSE: 'MIT',
    });
    assert.deepEqual(found.skipped, ['shot.png', '.github/workflows/x.json']);
    assert.equal(found.commit, 'c0ffee');
  });

  it('takes no links, nothing too large and no empty folder', async () => {
    const link = [blob('tidy/main.js', 'a', { mode: '120000' })];
    await assert.rejects(fetchPlugin(source, github(link)), /link or a submodule/);
    const large = [blob('tidy/main.js', 'a', { size: 3_000_000 })];
    await assert.rejects(fetchPlugin(source, github(large)), /too large/);
    await assert.rejects(fetchPlugin(source, github([blob('x.js', 'a')])), /no plugin files/);
  });
});

describe('who may publish what', () => {
  const verdict = (changes, state = nothing) =>
    judge({ 'extension.json': manifest(changes) }, ada, state).errors.join(' ');

  it('asks for the submitter’s own name as publisher', () => {
    assert.equal(verdict({}), '');
    assert.match(verdict({ publisher: 'grace' }), /your GitHub name in lowercase: "ada"/);
    assert.match(verdict({ publisher: 'kittycode' }), /reserved/);
  });

  it('keeps a publisher name with the account that used it first', () => {
    assert.match(verdict({}, { publishers: { ada: 8 } }), /belongs to another account/);
    assert.equal(verdict({}, { publishers: { ada: 7 } }), '');
  });

  it('takes an update only with a higher version', () => {
    const previous = { version: '1.2.0' };
    assert.match(verdict({ version: '1.2.0' }, { previous, publishers: {} }), /raise the version/);
    assert.match(verdict({ version: '1.1.9' }, { previous, publishers: {} }), /raise the version/);
    assert.equal(verdict({ version: '1.10.0' }, { previous, publishers: {} }), '');
  });
});

describe('the limits of the AI review', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const ask = (comments, issues) => async (path) =>
    path.includes('/comments') ? comments : issues;
  const asked = { repository: 'o/r', issue: '3', login: 'Ada' };
  const comment = { user: { login: 'github-actions[bot]' } };
  const issue = (created_at) => ({ created_at });

  it('stops after five checks of one issue, or many issues in a day', async () => {
    assert.equal(await reviewLimit(asked, ask([comment], []), now), undefined);
    assert.match(await reviewLimit(asked, ask(Array(5).fill(comment), []), now), /5 times/);
    const others = Array(100).fill({ user: { login: 'someone' } });
    assert.match(await reviewLimit(asked, ask(others, []), now), /commented on a lot/);
    const recent = Array(6).fill(issue('2026-12-25T11:00:00Z'));
    assert.match(await reviewLimit(asked, ask([], recent), now), /in one day/);
    const old = Array(9).fill(issue('2026-12-01T11:00:00Z'));
    assert.equal(await reviewLimit(asked, ask([], old), now), undefined);
  });
});

describe('what is written on GitHub', () => {
  const report = {
    id: 'ada.tidy',
    version: '1.0.0',
    displayName: 'Tidy` @everyone',
    description: 'Closes #1\nfor @someone',
    submitter: ada,
    url: 'https://github.com/ada/tidy',
    owner: 'ada',
    commit: 'c0ffee',
    permissions: ['editor.read'],
    warnings: ['```\n@someone'],
    skipped: [],
  };

  it('keeps submitted text from mentioning people or breaking out', () => {
    const review = {
      status: 'done',
      model: 'm',
      verdict: 'do_not_merge',
      summary: 'ping @someone ````',
      findings: [{ severity: 'high', file: 'main.js', problem: 'x' }],
    };
    const body = pullRequestBody(report, review, '12');
    assert.ok(body.startsWith('Closes #12'));
    assert.match(body, /Advises against merging/);
    // Outside of code spans and blocks, nothing of the submitter's remains.
    const outside = body.replace(/^(`{3,})text\n[\s\S]*?\n\1$/gm, '').replace(/`[^`\n]*`/g, '');
    assert.doesNotMatch(outside, /@|#1\b/);
  });

  it('says so when no review ran', () => {
    assert.match(pullRequestBody(report, undefined, '1'), /Not run/);
    const skipped = { status: 'skipped', reason: 'no API key is set up for this repository' };
    assert.match(pullRequestBody(report, skipped, '1'), /no API key/);
  });

  it('lists what keeps a plugin out', () => {
    assert.match(rejection(['main.js: @x']), /```text\nmain\.js: @x\n```/);
  });
});
