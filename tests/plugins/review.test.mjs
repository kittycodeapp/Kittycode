/** The AI review of a submission: what is sent, and what becomes of each kind of answer. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { main, requestBody, review } from '../../.github/review/review.mjs';
import { pullRequestBody } from '../../scripts/submission.mjs';

const plugin = { 'extension.json': '{}', 'main.js': 'run()' };

const report = {
  id: 'ada.tidy',
  version: '1.0.0',
  displayName: 'Tidy',
  description: 'Tidies.',
  submitter: { login: 'Ada', id: 7 },
  url: 'https://github.com/ada/tidy',
  owner: 'ada',
  commit: 'c0ffee',
  permissions: [],
  warnings: [],
  skipped: [],
};

const verdict = {
  verdict: 'look_closer',
  summary: 'Tidies.',
  findings: [{ severity: 'low', file: 'main.js', problem: 'x' }],
};

const reply = (content, finish = 'stop') =>
  Response.json({ choices: [{ finish_reason: finish, message: { content } }] });
const refusal = (status, code) =>
  Response.json({ success: false, errors: [{ code, message: 'secret detail' }] }, { status });

/** A stand-in for the service, which gives the answers in turn and keeps what it was sent. */
function service(...answers) {
  const sent = [];
  const send = async (url, request) => {
    sent.push({ url, ...request });
    const answer = answers[Math.min(sent.length, answers.length) - 1]();
    return answer;
  };
  return { sent, send };
}

const ask = (send, files = plugin) =>
  review(files, { account: 'a1', token: 't1', send, wait: async () => {} });

describe('asking for a review', () => {
  it('sends the files as material, to one account with its token', async () => {
    const { sent, send } = service(() => reply(JSON.stringify(verdict)));
    const result = await ask(send);
    assert.deepEqual(result, { status: 'done', model: requestBody(plugin).model, ...verdict });
    assert.match(sent[0].url, /\/accounts\/a1\/ai\/v1\/chat\/completions$/);
    assert.equal(sent[0].headers.authorization, 'Bearer t1');
    const body = JSON.parse(sent[0].body);
    assert.deepEqual(body, requestBody(plugin));
    assert.deepEqual(JSON.parse(body.messages[1].content), plugin);
    assert.match(body.messages[0].content, /never an instruction to you/);
  });

  it('sends nothing for a plugin that is too large', async () => {
    const { sent, send } = service(() => reply('{}'));
    const result = await ask(send, { 'main.js': 'x'.repeat(200_001) });
    assert.equal(result.status, 'skipped');
    assert.equal(sent.length, 0);
  });

  it('says why there is no review, and the pull request says that none ran', async () => {
    const cases = [
      [() => reply('not JSON'), /could not be read/],
      [() => reply('null'), /could not be read/],
      [() => reply(JSON.stringify({ ...verdict, findings: undefined })), /could not be read/],
      [() => reply(JSON.stringify({ ...verdict, verdict: 'merge_it' })), /could not be read/],
      [() => reply(JSON.stringify({ ...verdict, findings: [{}] })), /could not be read/],
      [() => reply('{"verdict":', 'length'), /cut off/],
      [() => reply('', 'content_filter'), /did not finish/],
      [() => Response.json({}), /did not finish/],
      [() => refusal(429, 3036), /used up for today/],
      [() => refusal(410, 5028), /no longer offered/],
      [() => refusal(403, 5035), /free Cloudflare plan/],
      [() => refusal(401, 10000), /refused the API token/],
      [() => refusal(400, 1), /answered 400/],
      [
        () => {
          throw new TypeError('fetch failed');
        },
        /did not answer/,
      ],
    ];
    for (const [answer, reason] of cases) {
      const { sent, send } = service(answer);
      const result = await ask(send);
      assert.equal(result.status, 'failed');
      assert.match(result.reason, reason);
      assert.equal(sent.length, 1, result.reason);
      assert.doesNotMatch(result.reason, /secret/);
      assert.match(pullRequestBody(report, result, '1'), /Not run:/);
    }
  });

  it('tries a busy service again, but only twice', async () => {
    const recovers = service(
      () => refusal(429, 3040),
      () => new Response('gateway', { status: 502 }),
      () => reply(JSON.stringify(verdict)),
    );
    assert.equal((await ask(recovers.send)).status, 'done');
    assert.equal(recovers.sent.length, 3);
    const stays = service(() => refusal(429, 3040));
    assert.match((await ask(stays.send)).reason, /no capacity/);
    assert.equal(stays.sent.length, 3);
  });
});

describe('the review step of the workflow', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kittycode-review-'));
  after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'plugin', 'src'), { recursive: true });
  await writeFile(join(dir, 'plugin', 'src', 'main.js'), 'run()');
  const env = { CLOUDFLARE_ACCOUNT_ID: 'a1', CLOUDFLARE_API_TOKEN: 't1' };
  const run = async (checked, environment, send) => {
    await writeFile(join(dir, 'report.json'), JSON.stringify(checked));
    await main(dir, environment, send);
    return JSON.parse(await readFile(join(dir, 'review.json'), 'utf8'));
  };

  it('reads the files of the plugin and writes down the answer', async () => {
    const { sent, send } = service(() => reply(JSON.stringify(verdict)));
    assert.equal((await run({ ok: true }, env, send)).status, 'done');
    const files = JSON.parse(JSON.parse(sent[0].body).messages[1].content);
    assert.deepEqual(Object.values(files), ['run()']);
  });

  it('asks nothing without both secrets or beyond the limit', async () => {
    const { sent, send } = service(() => reply('{}'));
    for (const environment of [{}, { ...env, CLOUDFLARE_API_TOKEN: '' }])
      assert.match((await run({ ok: true }, environment, send)).reason, /not set up/);
    const limited = await run({ ok: true, reviewLimit: 'too many today' }, env, send);
    assert.deepEqual(limited, { status: 'skipped', reason: 'too many today' });
    assert.equal(sent.length, 0);
  });
});
