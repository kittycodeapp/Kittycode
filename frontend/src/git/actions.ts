/** Git operations as the user invokes them: with progress, confirmation and error reports. */
import { openDiff, openFile } from '../editor/actions';
import { allDocuments, isDirty, openDocument } from '../editor/documents';
import { languageFor } from '../editor/languages';
import { api, type GitCommit, type GitEntry } from '../ipc';
import { errorMessage } from '../lib/errors';
import { basename, join } from '../lib/paths';
import { setting } from '../settings/store';
import { log } from '../state/output';
import { confirm, notify, prompt, quickPick, reportError } from '../state/ui';
import { absolutePath, refreshGit, useGit } from './store';

const repo = () => {
  const { root } = useGit.getState();
  if (!root) throw new Error('Open a folder first.');
  return root;
};

/** Runs a Git operation, shows it as busy, logs its output and refreshes the status. */
export async function run(label: string, operation: () => Promise<unknown>): Promise<boolean> {
  useGit.setState({ busy: `${label}…` });
  try {
    const output = await operation();
    if (typeof output === 'string' && output.trim()) log('Git', output.trim());
    return true;
  } catch (error) {
    const message = errorMessage(error);
    log('Git', `${label}: ${message}`);
    // Conflicts are a normal outcome of a merge or pull, not a failure of the command.
    if (message.includes('CONFLICT'))
      notify('There are merge conflicts. Resolve them, then stage and commit.', 'warning');
    else reportError(error, label);
    return false;
  } finally {
    useGit.setState({ busy: null });
    await refreshGit();
  }
}

export const stage = (paths: string[]) => run('Stage', () => api.git.stage(repo(), paths));
export const unstage = (paths: string[]) => run('Unstage', () => api.git.unstage(repo(), paths));

export async function discard(entries: GitEntry[]): Promise<void> {
  if (!entries.length) return;
  const tracked = entries.filter((e) => !e.untracked);
  const untracked = entries.filter((e) => e.untracked);
  const what = entries.length === 1 ? `“${basename(entries[0]!.path)}”` : `${entries.length} files`;
  const ask = setting.boolean('git.confirmDiscard') || untracked.length > 0;
  if (
    ask &&
    !(await confirm(
      `Discard changes in ${what}?`,
      untracked.length
        ? 'Untracked files are moved to the trash. Other changes cannot be restored.'
        : 'This cannot be undone.',
      'Discard',
      true,
    ))
  )
    return;
  await run('Discard', async () => {
    if (tracked.length)
      await api.git.discard(
        repo(),
        tracked.map((e) => e.path),
      );
    for (const entry of untracked) await api.trash(absolutePath(entry));
  });
}

export async function commit(message: string, amend: boolean): Promise<boolean> {
  if (!message.trim()) {
    notify('Enter a commit message.', 'warning');
    return false;
  }
  if (allDocuments().some((d) => isDirty(d.key))) {
    const ok = await confirm(
      'Commit with unsaved files?',
      'Unsaved changes are not part of the commit.',
      'Commit',
    );
    if (!ok) return false;
  }
  // The status on screen can lag behind a change just staged, here or in a terminal.
  await refreshGit();
  const { status } = useGit.getState();
  const staged = status?.entries.filter((e) => !e.untracked && e.index !== '.') ?? [];
  if (!staged.length && !amend && !status?.merging) {
    const all = status?.entries ?? [];
    if (!all.length) {
      notify('There is nothing to commit.');
      return false;
    }
    if (!(await confirm('Nothing is staged', 'Stage all changes and commit them?', 'Commit All')))
      return false;
    if (!(await stage(all.map((e) => e.path)))) return false;
  }
  return run('Commit', () => api.git.commit(repo(), message, amend));
}

export async function checkout(): Promise<void> {
  const branches = await api.git.branches(repo());
  const picked = await quickPick('Switch to a branch', [
    { id: '+new', label: 'Create new branch…' },
    ...branches
      .filter((b) => !b.current && !b.name.endsWith('/HEAD'))
      .map((b) => ({ id: b.name, label: b.name, detail: b.remote ? 'remote' : undefined })),
  ]);
  if (!picked) return;
  if (picked === '+new') return createBranch();
  const remote = branches.find((b) => b.name === picked)?.remote ?? false;
  await run('Switch branch', () => api.git.checkout(repo(), picked, remote));
}

export async function createBranch(): Promise<void> {
  const name = await prompt('New branch', {
    placeholder: 'feature/name',
    validate: (value) => (/^(?!-)[^\s~^:?*[\\]+$/.test(value) ? null : 'Not a valid branch name'),
  });
  if (name) await run('Create branch', () => api.git.createBranch(repo(), name));
}

export async function merge(): Promise<void> {
  const branches = await api.git.branches(repo());
  const picked = await quickPick(
    'Merge a branch into the current one',
    branches
      .filter((b) => !b.current && !b.name.endsWith('/HEAD'))
      .map((b) => ({ id: b.name, label: b.name })),
  );
  if (picked) await run(`Merge ${picked}`, () => api.git.merge(repo(), picked));
}

export const abortMerge = () => run('Abort merge', () => api.git.abortMerge(repo()));
export const fetch = () => run('Fetch', () => api.git.fetch(repo()));
export const pull = () => run('Pull', () => api.git.pull(repo()));
export const push = () => run('Push', () => api.git.push(repo()));
export const init = () => run('Initialize repository', () => api.git.init(repo()));

/** Compares a changed file: what is staged against HEAD, otherwise the file against the index. */
export async function showChange(entry: GitEntry, staged: boolean): Promise<void> {
  const root = repo();
  const path = absolutePath(entry);
  const name = basename(entry.path);
  try {
    if (entry.conflicted) return await openFile(path);
    const before = entry.originalPath ?? entry.path;
    if (staged) {
      const [original, modified] = await Promise.all([
        api.git.show(root, 'HEAD', before),
        api.git.show(root, '', entry.path),
      ]);
      openDiff(`staged:${entry.path}`, `${name} (staged)`, {
        original,
        modified,
        language: languageFor(path),
      });
      return;
    }
    const original = entry.untracked ? '' : await api.git.show(root, '', entry.path);
    const deleted = entry.worktree === 'D';
    const doc = deleted ? undefined : await openDocument(path);
    openDiff(
      `changes:${entry.path}`,
      `${name} (changes)`,
      {
        original,
        modifiedKey: doc?.key,
        modified: deleted ? '' : undefined,
        language: languageFor(path),
      },
      path,
    );
  } catch (error) {
    reportError(error, `Could not compare ${name}`);
  }
}

/** Shows what a commit changed, one file at a time. */
export async function showCommit(commitInfo: GitCommit, file?: string): Promise<void> {
  const root = repo();
  try {
    const files = await api.git.commitFiles(root, commitInfo.hash);
    const picked =
      file && files.some((f) => f.path === file)
        ? file
        : await quickPick(
            `${commitInfo.shortHash}: ${commitInfo.subject}`,
            files.map((f) => ({ id: f.path, label: f.path, detail: f.status })),
          );
    const change = files.find((f) => f.path === picked);
    if (!change) return;
    const parent = commitInfo.parents[0];
    const [original, modified] = await Promise.all([
      parent ? api.git.show(root, parent, change.originalPath ?? change.path) : '',
      api.git.show(root, commitInfo.hash, change.path),
    ]);
    openDiff(
      `commit:${commitInfo.hash}:${change.path}`,
      `${basename(change.path)} (${commitInfo.shortHash})`,
      { original, modified, language: languageFor(join(root, change.path)) },
    );
  } catch (error) {
    reportError(error, 'Could not show the commit');
  }
}
