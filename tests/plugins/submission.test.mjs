/** What happens to a plugin that someone sends in through the marketplace page. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pullRequestBody, reviewLimit } from '../../scripts/submission.mjs';
import { fetchPlugin, judge, parseSource } from '../../scripts/submission-rules.mjs';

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

describe('the link of a submission', () => {
  it('takes a repository, and a folder at a branch or tag', () => {
    assert.deepEqual(parseSource(' https://github.com/ada/tidy '), {
      url: 'https://github.com/ada/tidy',
      owner: 'ada',
      repo: 'tidy',
      ref: '',
      path: '',
    });
    const folder = parseSource('https://github.com/ada/all/tree/v1/plugins/tidy/');
    assert.deepEqual([folder.repo, folder.ref, folder.path], ['all', 'v1', 'plugins/tidy']);
    assert.equal(parseSource('https://github.com/ada/tidy.git').repo, 'tidy');
  });

  it('refuses anything else', () => {
    for (const link of [
      'http://github.com/ada/tidy',
      'https://gitlab.com/ada/tidy',
      'https://github.com/ada',
      'https://github.com/ada/..',
      'https://github.com/ada/tidy/tree/main/../..',
      'https://github.com/ada/tidy?x=$(id)',
      'https://github.com/ada/tidy\nhttps://github.com/eve/tidy',
      undefined,
    ])
      assert.throws(() => parseSource(link), /must be a link/, String(link));
  });
});

/** GitHub, as far as fetching asks it. */
function github({ tree = [], blobs = {}, refs = { 'heads/main': 'c0ffee' }, ...changes }) {
  const repository = {
    full_name: 'Ada/all',
    private: false,
    default_branch: 'main',
    owner: ada,
    ...changes,
  };
  const asked = [];
  const api = async (path) => {
    asked.push(path);
    const [, kind, rest] = /\/git\/(ref|tags|commits|trees)\/(.+)$/.exec(path) ?? [];
    if (!kind) return repository;
    if (kind === 'ref') {
      if (!refs[rest]) throw Object.assign(new Error('not found'), { status: 404 });
      return { object: { type: rest.endsWith('-annotated') ? 'tag' : 'commit', sha: refs[rest] } };
    }
    if (kind === 'tags') return { object: { type: 'commit', sha: 'beef' } };
    if (kind === 'commits') return { tree: { sha: 't' } };
    return { tree, truncated: false };
  };
  const read = async ({ sha }) => Buffer.from(blobs[sha] ?? '');
  return { api, read, asked };
}

const blob = (path, sha, more = {}) => ({
  path,
  sha,
  type: 'blob',
  mode: '100644',
  size: 1,
  ...more,
});

describe('fetching from the repository', () => {
  const source = { owner: 'ada', repo: 'all', ref: '', path: 'tidy' };
  const fetched = (state, from = source) => {
    const { api, read } = github(state);
    return fetchPlugin(from, api, read);
  };

  it('takes the plugin files of the folder and names what it leaves', async () => {
    const tree = [
      blob('README.md', 'other'),
      blob('tidy/extension.json', 'a'),
      blob('tidy/src/main.js', 'b'),
      blob('tidy/shot.png', 'c'),
      blob('tidy/.github/workflows/x.json', 'd'),
      blob('tidy/LICENSE', 'e'),
    ];
    const found = await fetched({ tree, blobs: { a: '{}', b: 'run()', e: 'MIT' } });
    assert.deepEqual(found.files, {
      'extension.json': '{}',
      'src/main.js': 'run()',
      LICENSE: 'MIT',
    });
    assert.deepEqual(found.skipped, ['shot.png', '.github/workflows/x.json']);
    assert.equal(found.commit, 'c0ffee');
    assert.equal(found.url, 'https://github.com/Ada/all/tree/c0ffee/tidy');
  });

  it('takes the owner from GitHub, also of a repository that moved', async () => {
    const tree = [blob('tidy/extension.json', 'a')];
    const moved = { tree, full_name: 'eve/tidy', owner: { login: 'eve', id: 9 } };
    const found = await fetched(moved);
    assert.deepEqual(found.owner, { login: 'eve', id: 9 });
    assert.match(found.url, /^https:\/\/github\.com\/eve\/tidy\//);
  });

  it('takes a branch or a tag of the repository, and no commit id', async () => {
    const tree = [blob('tidy/extension.json', 'a')];
    const at = (ref, refs) => fetched({ tree, refs }, { ...source, ref });
    assert.equal((await at('dev', { 'heads/dev': 'd1' })).commit, 'd1');
    assert.equal((await at('v1', { 'tags/v1': 'e2' })).commit, 'e2');
    assert.equal((await at('v1-annotated', { 'tags/v1-annotated': 'tag' })).commit, 'beef');
    // A fork's commit is served under the repository's address, but it is no branch of it.
    const fork = '1234567890123456789012345678901234567890';
    const { api, read, asked } = github({ tree, refs: {} });
    await assert.rejects(
      fetchPlugin({ ...source, ref: fork }, api, read),
      /no branch or tag.*commit id is not taken/,
    );
    assert.ok(!asked.some((path) => /\/git\/(commits|trees)\//.test(path)));
  });

  it('takes no private repository, no links, nothing too large and no empty folder', async () => {
    await assert.rejects(fetched({ private: true }), /has to be public/);
    const link = [blob('tidy/main.js', 'a', { mode: '120000' })];
    await assert.rejects(fetched({ tree: link }), /link or a submodule/);
    const large = [blob('tidy/main.js', 'a', { size: 3_000_000 })];
    await assert.rejects(fetched({ tree: large }), /too large/);
    await assert.rejects(fetched({ tree: [blob('x.js', 'a')] }), /no plugin files/);
  });
});

describe('who may publish what', () => {
  const verdict = (changes, state = nothing) =>
    judge({ 'extension.json': manifest(changes) }, ada, state).errors.join(' ');

  it('asks for the name of the repository’s owner as publisher', () => {
    assert.equal(verdict({}), '');
    assert.match(verdict({ publisher: 'grace' }), /owner in lowercase: "ada"/);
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

describe('the limit of the AI review', () => {
  it('counts the submissions of the last day', async () => {
    const asked = [];
    const runs = (total_count) => async (path) => {
      asked.push(path);
      return { total_count };
    };
    const now = Date.parse('2026-12-25T12:00:00Z');
    assert.equal(await reviewLimit('o/r', runs(20), now), undefined);
    assert.match(await reviewLimit('o/r', runs(21), now), /more than 20 submissions/);
    assert.match(asked[0], /plugin-submission\.yml\/runs.*created=%3E%3D2026-12-24T12%3A00%3A00Z/);
  });
});

describe('what is written on GitHub', () => {
  const report = {
    id: 'ada.tidy',
    version: '1.0.0',
    displayName: 'Tidy` @everyone',
    description: 'Closes #1\nfor @someone',
    owner: ada,
    url: 'https://github.com/Ada/tidy/tree/c0ffee',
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
    const body = pullRequestBody(report, review);
    assert.match(body, /From: `Ada`, the owner of the repository/);
    assert.match(body, /asks nobody to sign in/);
    assert.match(body, /Advises against merging/);
    // Outside of code spans and blocks, nothing of the submitter's remains.
    const outside = body.replace(/^(`{3,})text\n[\s\S]*?\n\1$/gm, '').replace(/`[^`\n]*`/g, '');
    assert.doesNotMatch(outside, /@|#1\b/);
  });

  it('says so when no review ran', () => {
    assert.match(pullRequestBody(report, undefined), /Not run/);
    const skipped = { status: 'skipped', reason: 'no API key is set up for this repository' };
    assert.match(pullRequestBody(report, skipped), /no API key/);
  });
});
