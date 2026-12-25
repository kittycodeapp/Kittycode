#!/usr/bin/env node
/**
 * Takes a plugin submitted through the issue form towards a pull request.
 *
 *   node scripts/submission.mjs check <dir>     fetches the plugin into <dir> and checks it
 *   node scripts/submission.mjs propose <dir>   opens the pull request and answers the issue
 *
 * The submitted files are data only: they are fetched through GitHub's API and never run.
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugin, LIMITS } from './plugin-rules.mjs';

/** Names that only the project itself publishes under. */
const RESERVED_PUBLISHERS = ['kittycode', 'examples'];
const ID = /^[a-z0-9][a-z0-9-]{0,63}\.[a-z0-9][a-z0-9-]{0,63}$/;
/** An AI review costs money, so there are limits to asking for one. */
const REVIEWS_PER_ISSUE = 5;
const ISSUES_PER_DAY = 5;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Where the submitted plugin is, as the issue form names it. */
export function parseSource(body) {
  const answer = /^### Plugin repository\s*\n+([^\n]+)/m.exec(String(body).replaceAll('\r', ''));
  const url = answer?.[1].trim() ?? '';
  const parts =
    /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9._-]{1,100})(\/[A-Za-z0-9._/-]*)?)?\/?$/.exec(
      url,
    );
  const [, owner, repo, ref = 'HEAD', path = ''] = parts ?? [];
  const folder = path.split('/').filter(Boolean);
  if (!parts || [repo, ref, ...folder].some((part) => part === '.' || part === '..'))
    throw new Error(
      'The repository must be a link like https://github.com/you/plugin, or ' +
        'https://github.com/you/plugins/tree/main/folder. A branch name with "/" is not ' +
        'supported; use a tag or a commit there.',
    );
  return { url, owner, repo, ref, path: folder.join('/') };
}

/** Whether a file of the repository is part of the plugin. */
const belongs = (path) =>
  !path.split('/').some((part) => part.startsWith('.') || part === 'node_modules') &&
  /(\.(js|json|md|txt)|(^|\/)LICENSE)$/.test(path);

/** The plugin's files as texts, from one commit. `api` asks GitHub. */
export async function fetchPlugin({ owner, repo, ref, path }, api) {
  const base = `repos/${owner}/${repo}`;
  const commit = await api(`${base}/commits/${encodeURIComponent(ref)}`);
  const { tree, truncated } = await api(`${base}/git/trees/${commit.commit.tree.sha}?recursive=1`);
  if (truncated) throw new Error('The repository is too large. Give the plugin one of its own.');
  const prefix = path && `${path}/`;
  const taken = [];
  const skipped = [];
  for (const entry of tree) {
    if (entry.type === 'tree' || !entry.path.startsWith(prefix)) continue;
    const name = entry.path.slice(prefix.length);
    if (!belongs(name)) skipped.push(name);
    else if (entry.type !== 'blob' || entry.mode === '120000')
      throw new Error(`${name} is a link or a submodule; only plain files are taken.`);
    else taken.push({ name, sha: entry.sha, size: entry.size });
  }
  if (!taken.length) throw new Error('There are no plugin files at that address.');
  const size = taken.reduce((sum, file) => sum + file.size, 0);
  if (taken.length > LIMITS.files || size > LIMITS.bytes)
    throw new Error(`The plugin is too large: at most ${LIMITS.files} files and 2 MB.`);
  const files = {};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const { name, sha } of taken) {
    const blob = await api(`${base}/git/blobs/${sha}`);
    try {
      files[name] = decoder.decode(Buffer.from(blob.content, 'base64'));
    } catch {
      throw new Error(`${name} is not UTF-8 text.`);
    }
  }
  return { commit: commit.sha, files, skipped };
}

const triple = (version) => version.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [triple(a), triple(b)];
  const at = x.findIndex((part, index) => part !== y[index]);
  return at >= 0 && x[at] > y[at];
};

/**
 * The structure rules, plus who may publish what. `previous` is the manifest that is in the
 * marketplace already, `publishers` maps each publisher name to its GitHub account id.
 */
export function judge(files, { login, id }, { previous, publishers }) {
  const { errors, warnings, manifest } = checkPlugin(files);
  if (manifest) {
    const { publisher, version } = manifest;
    if (RESERVED_PUBLISHERS.includes(publisher))
      errors.push(`The publisher "${publisher}" is reserved.`);
    else if (publisher !== login.toLowerCase())
      errors.push(`publisher must be your GitHub name in lowercase: "${login.toLowerCase()}".`);
    else if (Object.hasOwn(publishers, publisher) && publishers[publisher] !== id)
      errors.push(`The publisher name "${publisher}" belongs to another account.`);
    if (previous && !errors.length && !newer(version, previous.version))
      errors.push(`Version ${previous.version} is in the marketplace already; raise the version.`);
  }
  return { errors, warnings, manifest };
}

const json = async (path, missing) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw error;
  }
};

async function api(path) {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      'x-github-api-version': '2022-11-28',
    },
  });
  if (response.ok) return response.json();
  throw new Error(
    response.status === 404 || response.status === 422
      ? 'GitHub does not find that repository, folder or version. Is it public?'
      : `GitHub answered ${response.status}.`,
  );
}

/** Why no AI review should be bought for this submission, if so. */
export async function reviewLimit({ repository, issue, login }, ask, now = Date.now()) {
  const comments = await ask(`repos/${repository}/issues/${issue}/comments?per_page=100`);
  // Only the oldest hundred are read, so a full page counts as too many.
  const checks = comments.filter((c) => c.user.login === 'github-actions[bot]').length;
  if (checks >= REVIEWS_PER_ISSUE || comments.length >= 100)
    return `this submission has been checked ${REVIEWS_PER_ISSUE} times or commented on a lot`;
  const yesterday = now - 24 * 60 * 60 * 1000;
  const issues = await ask(
    `repos/${repository}/issues?creator=${login}&state=all&per_page=100` +
      `&since=${new Date(yesterday).toISOString()}`,
  );
  if (issues.filter((i) => Date.parse(i.created_at) > yesterday).length > ISSUES_PER_DAY)
    return `more than ${ISSUES_PER_DAY} submissions in one day`;
  return undefined;
}

async function check(out) {
  const { ISSUE_BODY, ISSUE_NUMBER, SUBMITTER, SUBMITTER_ID, GITHUB_REPOSITORY } = process.env;
  const submitter = { login: SUBMITTER, id: Number(SUBMITTER_ID) };
  const report = { submitter, errors: [], warnings: [], skipped: [] };
  await mkdir(join(out, 'plugin'), { recursive: true });
  try {
    const source = parseSource(ISSUE_BODY);
    Object.assign(report, { url: source.url, owner: source.owner });
    const { commit, files, skipped } = await fetchPlugin(source, api);
    Object.assign(report, { commit, skipped });
    const manifest = checkPlugin(files).manifest;
    const id = `${manifest?.publisher}.${manifest?.name}`;
    const extensions = join(root, 'extensions');
    const previous = ID.test(id)
      ? await json(join(extensions, id, 'extension.json'), undefined)
      : undefined;
    const publishers = await json(join(extensions, 'publishers.json'), {});
    const result = judge(files, submitter, { previous, publishers });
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
      report.reviewLimit = await reviewLimit(
        { repository: GITHUB_REPOSITORY, issue: ISSUE_NUMBER, login: SUBMITTER },
        api,
      );
    }
  } catch (error) {
    report.errors.push(error.message);
  }
  report.ok = !report.errors.length;
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report.ok ? `${report.id} ${report.version} passed` : report.errors.join('\n'));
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
    return `**Not run:** ${review?.reason ?? 'the review step did not finish'}. Review the code yourself.`;
  const findings = review.findings.map((f) => `[${f.severity}] ${f.file}: ${f.problem}`);
  return [
    `**${VERDICTS[review.verdict] ?? 'Unknown verdict.'}**`,
    block([review.summary, ...(findings.length ? ['', ...some(findings)] : [])]),
    'The AI only advises, and submitted text can try to mislead it. Read the code before merging.',
  ].join('\n\n');
}

export function pullRequestBody(report, review, issue) {
  const permissions = report.permissions.length
    ? report.permissions.map(inline).join(', ')
    : 'none';
  return [
    `Closes #${Number(issue)}`,
    [
      `- Plugin: ${inline(report.id)} ${inline(report.version)}, ` +
        (report.previous ? `an update from ${inline(report.previous)}` : 'new'),
      `- Name: ${inline(report.displayName)}`,
      `- Description: ${inline(report.description)}`,
      `- Submitted by: ${inline(report.submitter.login)}`,
      `- Source: ${report.url} (commit \`${report.commit}\`, owner ${inline(report.owner)})`,
      `- Permissions: ${permissions}`,
    ].join('\n'),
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

export const rejection = (errors) =>
  [
    'This plugin cannot be taken yet:',
    block(some(errors)),
    'Fix it, then edit the text of this issue (any change) to have it checked again.',
  ].join('\n\n');

async function propose(out) {
  const { ISSUE_NUMBER, GITHUB_REPOSITORY } = process.env;
  const issue = String(Number(ISSUE_NUMBER));
  const report = await json(join(out, 'report.json'));
  const review = await json(join(out, 'review.json'), undefined);
  const run = (program, ...args) =>
    execFileSync(program, args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'inherit'],
    });
  const file = async (name, text) => {
    const path = join(out, name);
    await writeFile(path, text);
    return path;
  };
  const comment = async (text) =>
    run('gh', 'issue', 'comment', issue, '--body-file', await file('comment.md', text));

  if (!report.ok) return comment(rejection(report.errors));
  // Every run answers, also a failed one: the answers are what the review limit counts.
  try {
    await openPullRequest();
  } catch (error) {
    await comment('The pull request could not be prepared. A maintainer has to look at this.');
    throw error;
  }

  async function openPullRequest() {
    if (!ID.test(report.id)) throw new Error(`not an extension id: ${report.id}`);
    const branch = `plugin/issue-${issue}`;
    const title = `Plugin: ${report.id} ${report.version}`;
    const target = join(root, 'extensions', report.id);
    run('git', 'switch', '-C', branch);
    await rm(target, { recursive: true, force: true });
    await cp(join(out, 'plugin'), target, { recursive: true });
    const registry = join(root, 'extensions', 'publishers.json');
    const publishers = await json(registry, {});
    publishers[report.id.split('.')[0]] = report.submitter.id;
    const sorted = Object.fromEntries(Object.entries(publishers).sort());
    await writeFile(registry, `${JSON.stringify(sorted, null, 2)}\n`);
    run('git', 'add', '--all', target, registry);
    const { id, login } = report.submitter;
    run(
      'git',
      '-c',
      'user.name=github-actions[bot]',
      '-c',
      'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit',
      `--author=${login} <${id}+${login}@users.noreply.github.com>`,
      '-m',
      title,
    );
    // The branch is this workflow's own: an edited submission replaces what it held.
    run('git', 'push', '--force', 'origin', branch);

    const text = pullRequestBody(report, review, issue);
    const body = await file('pull-request.md', text);
    const open = run(
      'gh',
      'pr',
      'list',
      '--head',
      branch,
      '--json',
      'url',
      '-q',
      '.[0].url',
    ).trim();
    let url = open;
    if (open) run('gh', 'pr', 'edit', open, '--title', title, '--body-file', body);
    else {
      try {
        url = run(
          'gh', 'pr', 'create', '--head', branch, '--base', 'main', '--title', title,
          '--body-file', body,
        ).trim(); // prettier-ignore
      } catch {
        // The repository does not let workflows open pull requests.
        url = '';
      }
    }
    await comment(
      url
        ? `Thank you. The pull request is ${url}. A person reviews it before it appears in the ` +
            'marketplace.'
        : [
            'Thank you, the plugin passed the check. A maintainer opens the pull request from ' +
              `https://github.com/${GITHUB_REPOSITORY}/compare/main...${branch}?expand=1`,
            'What it should say:',
            text,
          ].join('\n\n'),
    );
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
