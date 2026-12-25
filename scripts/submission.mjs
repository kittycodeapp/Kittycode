#!/usr/bin/env node
/**
 * Takes a plugin sent in through the marketplace page towards a pull request.
 *
 *   node scripts/submission.mjs check <dir>     fetches the plugin into <dir> and checks it
 *   node scripts/submission.mjs propose <dir>   opens or updates its pull request
 *
 * The submitted files are data only: they are fetched through GitHub's API and never run.
 */
import { execFileSync } from 'node:child_process';
import { appendFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugin } from './plugin-rules.mjs';
import { fetchPlugin, ID, judge, parseSource } from './submission-rules.mjs';

/** Reviews share a free allowance per day, so not every submission gets one. */
const REVIEWS_PER_DAY = 20;
/** The account that workflows commit as. */
const ACTIONS = { login: 'github-actions[bot]', id: 41898282 };
const NOT_RUN = '**Not run:**';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * The account a publisher name belongs to. A file for each, so that two open pull requests
 * never change the same one; with its two dots it cannot be taken for a plugin's folder.
 */
const publisherFile = (publisher) => join(root, 'extensions', `${publisher}.publisher.json`);

const json = async (path, missing) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw error;
  }
};

async function github(path, token, { method = 'GET', body } = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
    body: body && JSON.stringify(body),
  });
  if (response.ok) return response.json();
  const error = new Error(
    response.status === 404
      ? 'GitHub does not find that repository, folder or version. Is it public?'
      : `GitHub answered ${response.status}.`,
  );
  error.status = response.status;
  throw error;
}

/** Shown on the page of the workflow run. */
async function tell(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
}

/** The open pull request of a plugin, if there is one. */
async function openPullRequest(repository, id, ask) {
  const [owner] = repository.split('/');
  const [open] = await ask(`repos/${repository}/pulls?state=open&head=${owner}:plugin/${id}`);
  return open;
}

/** Why no AI review should be asked for, if so. */
export async function reviewLimit(repository, ask, now = Date.now()) {
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const { total_count: runs } = await ask(
    `repos/${repository}/actions/workflows/plugin-submission.yml/runs?per_page=1` +
      `&created=${encodeURIComponent(`>=${since}Z`)}`,
  );
  return runs > REVIEWS_PER_DAY
    ? `more than ${REVIEWS_PER_DAY} submissions within a day`
    : undefined;
}

async function check(out) {
  const { REPOSITORY_LINK, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  const ask = (path) => github(path, GH_TOKEN);
  const read = async ({ repository, sha }) =>
    Buffer.from((await ask(`repos/${repository}/git/blobs/${sha}`)).content, 'base64');
  const report = { errors: [], warnings: [], skipped: [] };
  await mkdir(join(out, 'plugin'), { recursive: true });
  try {
    const { owner, url, commit, files, skipped } = await fetchPlugin(
      parseSource(REPOSITORY_LINK),
      ask,
      read,
    );
    Object.assign(report, { owner, url, commit, skipped });
    const manifest = checkPlugin(files).manifest;
    const id = `${manifest?.publisher}.${manifest?.name}`;
    let previous;
    let known;
    // Only a well-formed id names a path.
    if (ID.test(id)) {
      previous = await json(join(root, 'extensions', id, 'extension.json'), undefined);
      known = await json(publisherFile(manifest.publisher), undefined);
    }
    const publishers = known ? { [manifest.publisher]: known.id } : {};
    const result = judge(files, owner, { previous, publishers });
    report.errors = result.errors;
    report.warnings = result.warnings;
    if (!report.errors.length) {
      const { version, displayName, description, permissions = [] } = result.manifest;
      Object.assign(report, { id, version, displayName, description, permissions });
      report.previous = previous?.version;
      for (const [path, text] of Object.entries(files)) {
        const target = join(out, 'plugin', path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, text);
      }
      // Sent in again without a change: the pull request says all of it already.
      const open = await openPullRequest(GITHUB_REPOSITORY, id, ask);
      if (open?.body?.includes(commit) && !open.body.includes(NOT_RUN))
        report.proposed = open.html_url;
      else report.reviewLimit = await reviewLimit(GITHUB_REPOSITORY, ask);
    }
  } catch (error) {
    report.errors.push(error.message);
  }
  report.ok = !report.errors.length;
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (!report.ok) {
    await tell(`This plugin cannot be taken:\n\n${block(report.errors)}`);
    process.exitCode = 1;
  } else await tell(`\`${report.id}\` \`${report.version}\` passed the structure check.`);
}

/** Text from outside, shown as it is: no links, mentions or markup come of it. */
const inline = (text) => `\`${String(text).replace(/[`\r\n]+/g, ' ')}\``;
const block = (lines) => {
  const text = lines.join('\n');
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
};
const some = (list) =>
  list.length > 30 ? [...list.slice(0, 30), `… ${list.length - 30} more`] : list;

const VERDICTS = {
  looks_fine: 'Nothing stood out.',
  look_closer: '⚠️ Look closer.',
  do_not_merge: '⛔ Advises against merging.',
};

function reviewText(review) {
  if (review?.status !== 'done')
    return `${NOT_RUN} ${review?.reason ?? 'the review step did not finish'}. Review the code yourself.`;
  const findings = review.findings.map((f) => `[${f.severity}] ${f.file}: ${f.problem}`);
  return [
    `**${VERDICTS[review.verdict] ?? 'Unknown verdict.'}**`,
    block([review.summary, ...(findings.length ? ['', ...some(findings)] : [])]),
    'The AI only advises, and submitted text can try to mislead it. Read the code before merging.',
  ].join('\n\n');
}

export function pullRequestBody(report, review) {
  const permissions = report.permissions.length
    ? report.permissions.map(inline).join(', ')
    : 'none';
  return [
    [
      `- Plugin: ${inline(report.id)} ${inline(report.version)}, ` +
        (report.previous ? `an update from ${inline(report.previous)}` : 'new'),
      `- Name: ${inline(report.displayName)}`,
      `- Description: ${inline(report.description)}`,
      `- From: ${inline(report.owner.login)}, the owner of the repository`,
      `- Source: ${report.url}`,
      `- Permissions: ${permissions}`,
    ].join('\n'),
    'Sent in through the marketplace page, which asks nobody to sign in: the publisher name ' +
      'says whose repository the code is from, not who sent it.',
    '### Structure check',
    'Passed.',
    report.warnings.length ? `Warnings:\n\n${block(report.warnings)}` : '',
    report.skipped.length
      ? `Files of the repository that are not part of the plugin:\n\n${block(some(report.skipped))}`
      : '',
    '### AI review',
    reviewText(review),
    'Merging this publishes the plugin in the marketplace.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function propose(out) {
  const { GITHUB_REPOSITORY, GH_TOKEN, PR_TOKEN } = process.env;
  const report = await json(join(out, 'report.json'));
  if (!report.ok) return;
  if (report.proposed) return tell(`Nothing changed since ${report.proposed}.`);
  if (!ID.test(report.id)) throw new Error(`not an extension id: ${report.id}`);
  // With a person's token the pull request is theirs; without one it is the workflow's.
  const ask = (path, options) => github(path, PR_TOKEN || GH_TOKEN, options);
  const account = PR_TOKEN ? await ask('user') : ACTIONS;
  const email = `${account.id}+${account.login}@users.noreply.github.com`;
  const run = (program, ...args) =>
    execFileSync(program, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });

  // The branch is this workflow's own: a newer submission replaces what it held.
  const branch = `plugin/${report.id}`;
  const title = `Plugin: ${report.id} ${report.version}`;
  const target = join(root, 'extensions', report.id);
  run('git', 'switch', '-C', branch);
  await rm(target, { recursive: true, force: true });
  await cp(join(out, 'plugin'), target, { recursive: true });
  const ownerFile = publisherFile(report.id.split('.')[0]);
  await writeFile(ownerFile, `${JSON.stringify({ id: report.owner.id }, null, 2)}\n`);
  run('git', 'add', '--all', target, ownerFile);
  const identity = ['-c', `user.name=${account.login}`, '-c', `user.email=${email}`];
  run('git', ...identity, 'commit', '-m', title);
  run('git', 'push', '--force', 'origin', branch);

  const body = pullRequestBody(report, await json(join(out, 'review.json'), undefined));
  const open = await openPullRequest(GITHUB_REPOSITORY, report.id, ask);
  const pulls = `repos/${GITHUB_REPOSITORY}/pulls`;
  try {
    const pull = open
      ? await ask(`${pulls}/${open.number}`, { method: 'PATCH', body: { title, body } })
      : await ask(pulls, { method: 'POST', body: { title, body, head: branch, base: 'main' } });
    await tell(`The pull request: ${pull.html_url}`);
  } catch (error) {
    await tell(
      `The pull request could not be opened. Open it from ` +
        `https://github.com/${GITHUB_REPOSITORY}/compare/main...${branch}?expand=1`,
    );
    throw error;
  }
}

async function main([command, out]) {
  if (command === 'check' && out) await check(resolve(out));
  else if (command === 'propose' && out) await propose(resolve(out));
  else {
    console.error('usage: submission.mjs check <dir> | propose <dir>');
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
